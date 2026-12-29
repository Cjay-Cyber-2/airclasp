import {parseAmount} from '../airlock.ts'
import {ed25519} from '@noble/curves/ed25519.js'
import {concat, fromHex, toHex, utf8} from './bytes.ts'
import {signClaim, verifyClaim, type Deployment, type SignedClaim} from './claim.ts'
import {matchesPalm, type PalmCode, type PalmTemplate} from './palm.ts'
import {paymentId, signRequest, verifyRequest, type PaymentRequest} from './request.ts'
import {SecureChannel, sessionKeys, type SessionKeys} from './session.ts'
import type {Outgoing, ReserveListing, Wallet} from './wallet.ts'

/** A two-way connection to one nearby phone. Radios implement this. */
export interface Link {
  send(message: Uint8Array): void
  onMessage(handler: (message: Uint8Array) => void): void
  onClose(handler: () => void): void
  close(): void
}

export interface Environment {
  deployment: Deployment
  wallet: Wallet
  now(): number
  random(bytes: number): Uint8Array
  /** Downloads the public reserve list again. Fails when there is no internet. */
  refresh?(): Promise<void>
}

export const REQUEST_LIFETIME_MS = 3 * 60_000
export const APPROVAL_LIFETIME_MS = 60_000
export const RECEIPT_TIMEOUT_MS = 6_000

const HELLO = 1
const OFFER = 2
const SEALED = 3
const PROOF_DOMAIN = utf8('airclasp:device:v1')

/** Proof that the phone in this conversation holds the reserve's device key. */
const deviceProof = (channel: SecureChannel, request: string) =>
  concat(PROOF_DOMAIN, channel.transcript, fromHex(request))

type ToPayee =
  | {type: 'select'; name: string; reserveId: string; deviceKey: string; proof: string}
  | {type: 'armed'}
  | {type: 'hand'; matched: boolean}
  | {type: 'claim'; signed: SignedClaim; simulatedHand: boolean}
  | {type: 'cancel'}

type ToPayer =
  | {type: 'ready'; challenge: string}
  | {type: 'refuse'; reason: string}
  | {type: 'release'; challenge: string; palm: PalmCode; simulated: boolean}
  | {type: 'saved'; paymentId: string}
  | {type: 'cancel'}

const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong'

abstract class Session<State extends {step: string}> {
  #listeners = new Set<(state: State) => void>()
  protected readonly link: Link
  protected readonly env: Environment
  state: State

  constructor(link: Link, env: Environment, initial: State) {
    this.link = link
    this.env = env
    this.state = initial
  }

  subscribe(listener: (state: State) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  protected go(state: State) {
    this.state = state
    for (const listener of this.#listeners) listener(state)
  }
}

export type PayerState =
  | {step: 'connecting'}
  | {step: 'offered'; request: PaymentRequest}
  | {step: 'asking'; request: PaymentRequest}
  | {step: 'accepted'; request: PaymentRequest}
  | {step: 'approved'; request: PaymentRequest}
  | {step: 'armed'; request: PaymentRequest; retry: boolean}
  | {step: 'sending'; request: PaymentRequest; payment: Outgoing}
  | {step: 'delivered'; request: PaymentRequest; payment: Outgoing}
  | {step: 'unknown'; request: PaymentRequest; payment: Outgoing}
  | {step: 'stopped'; reason: string}

export const OUT_OF_RANGE = 'The other phone went out of range'

export type PayerSecrets = {
  template: PalmTemplate
  /** Called once, after a matching palm. It must return the raw device key for signing. */
  deviceSecret: Uint8Array
}

/** The phone that pays. It holds the money decision from start to finish. */
export class PayerSession extends Session<PayerState> {
  #keys: SessionKeys
  #channel: SecureChannel | null = null
  #amount: string | null = null
  #challenge: string | null = null
  #approvedUntilMs = 0
  #secrets: PayerSecrets | null = null
  /** The hand that picked the money up. The same one has to put it down. */
  #held: PalmCode | null = null
  #simulated = false
  #timer: ReturnType<typeof setTimeout> | null = null

  constructor(link: Link, env: Environment) {
    super(link, env, {step: 'connecting'})
    this.#keys = sessionKeys(env.random(32))
    link.onMessage(bytes => this.#receive(bytes))
    link.onClose(() => this.#closed())
    link.send(concat(new Uint8Array([HELLO]), this.#keys.publicKey))
  }

  #send(payload: ToPayee) {
    this.link.send(concat(new Uint8Array([SEALED]), this.#channel!.seal(payload)))
  }

  /** Ask this recipient to accept a payment from our reserve. Our own checks run first. */
  select(amount: string, deviceSecret: Uint8Array) {
    if (this.state.step !== 'offered') throw new Error('Not ready')
    const {request} = this.state
    this.env.wallet.check(request, amount, this.env.now())
    const {reserve, name} = this.env.wallet.state
    this.#amount = amount
    this.go({step: 'asking', request})
    this.#send({
      type: 'select', name, reserveId: reserve!.id, deviceKey: reserve!.deviceKey,
      proof: toHex(ed25519.sign(deviceProof(this.#channel!, paymentId(request)), deviceSecret)),
    })
  }

  /** The owner unlocked the phone for exactly these terms. It lapses on its own. */
  approve(terms: string, secrets: PayerSecrets) {
    if (this.state.step !== 'accepted') throw new Error('Not ready')
    if (terms !== paymentId(this.state.request)) throw new Error('Payment details changed')
    this.#approvedUntilMs = this.env.now() + APPROVAL_LIFETIME_MS
    this.#secrets = secrets
    this.go({step: 'approved', request: this.state.request})
  }

  /** An open palm was read on our own camera and then closed. */
  grab(palm: PalmCode, simulated: boolean): boolean {
    if (this.state.step !== 'approved' || !this.#secrets) throw new Error('Not ready')
    if (!this.#stillApproved()) return false
    if (!matchesPalm(this.#secrets.template, palm)) return false
    this.#held = palm
    this.#simulated = simulated
    this.go({step: 'armed', request: this.state.request, retry: false})
    this.#send({type: 'armed'})
    return true
  }

  cancel() {
    if (['sending', 'delivered', 'unknown', 'stopped'].includes(this.state.step)) return
    if (this.#channel) this.#send({type: 'cancel'})
    this.#stop('Payment cancelled. Nothing was sent')
    this.link.close()
  }

  #stillApproved(): boolean {
    if (this.env.now() < this.#approvedUntilMs) return true
    if (this.#channel) this.#send({type: 'cancel'})
    this.#stop('Your approval ran out. Nothing was sent')
    return false
  }

  #forget() {
    this.#secrets?.deviceSecret.fill(0)
    this.#secrets = null
    this.#held = null
    this.#challenge = null
  }

  #stop(reason: string) {
    this.#forget()
    this.go({step: 'stopped', reason})
  }

  #closed() {
    if (this.state.step === 'sending') this.#unknown()
    else if (!['delivered', 'unknown', 'stopped'].includes(this.state.step)) {
      this.#stop(`${OUT_OF_RANGE}. Nothing was sent`)
    }
  }

  #unknown() {
    if (this.#timer) clearTimeout(this.#timer)
    if (this.state.step === 'sending') this.go({...this.state, step: 'unknown'})
  }

  #receive(bytes: Uint8Array) {
    try {
      if (bytes[0] === OFFER && this.state.step === 'connecting') {
        const peer = bytes.slice(1, 33)
        this.#channel = new SecureChannel('payer', this.#keys, peer)
        const signed = this.#channel.open(bytes.slice(33)) as Parameters<typeof verifyRequest>[0]
        const request = verifyRequest(signed, this.env.deployment, toHex(peer))
        this.go({step: 'offered', request})
      } else if (bytes[0] === SEALED && this.#channel) {
        this.#handle(this.#channel.open(bytes.slice(1)) as ToPayer)
      } else {
        throw new Error('Unexpected message')
      }
    } catch (error) {
      if (this.state.step === 'sending') this.#unknown()
      else if (!['delivered', 'unknown', 'stopped'].includes(this.state.step)) {
        this.#stop(message(error))
        this.link.close()
      }
    }
  }

  #handle(incoming: ToPayer) {
    const state = this.state
    if (incoming.type === 'ready' && state.step === 'asking') {
      this.#challenge = incoming.challenge
      this.go({step: 'accepted', request: state.request})
    } else if (incoming.type === 'refuse' && 'request' in state && !('payment' in state)) {
      this.#stop(incoming.reason)
    } else if (incoming.type === 'cancel' && !('payment' in state)) {
      this.#stop('The other person cancelled. Nothing was sent')
    } else if (incoming.type === 'release' && state.step === 'armed') {
      this.#release(incoming, state.request)
    } else if (incoming.type === 'saved' && (state.step === 'sending' || state.step === 'unknown') &&
        incoming.paymentId === state.payment.paymentId) {
      if (this.#timer) clearTimeout(this.#timer)
      this.env.wallet.markDelivered(incoming.paymentId)
      this.go({...state, step: 'delivered'})
    }
  }

  #release(incoming: Extract<ToPayer, {type: 'release'}>, request: PaymentRequest) {
    if (!this.#stillApproved()) return
    const {template, deviceSecret} = this.#secrets!
    const fresh = incoming.challenge === this.#challenge
    const matched = fresh && matchesPalm(template, incoming.palm) && matchesPalm({samples: this.#held!.cells}, incoming.palm)
    this.#send({type: 'hand', matched})
    if (!matched) {
      this.go({step: 'armed', request, retry: true})
      return
    }
    const simulatedHand = this.#simulated || incoming.simulated
    // The debit and the signed claim are both on disk before a byte leaves this phone.
    const payment = this.env.wallet.commit(request, this.#amount!, this.env.now(),
      claim => signClaim(this.env.deployment, claim, deviceSecret))
    this.#forget()
    this.go({step: 'sending', request, payment})
    this.#timer = setTimeout(() => this.#unknown(), RECEIPT_TIMEOUT_MS)
    this.#send({type: 'claim', signed: payment.signed!, simulatedHand})
  }
}

export type PayeeState =
  | {step: 'waiting'}
  | {step: 'joined'; payer: string; reserve: ReserveListing}
  | {step: 'hand'; payer: string; reserve: ReserveListing; retry: boolean}
  | {step: 'checking'; payer: string; reserve: ReserveListing}
  | {step: 'received'; payer: string; paymentId: string}
  | {step: 'stopped'; reason: string}

export type PayeeTerms = {
  name: string
  account: string
  /** Signs requests on this phone. See `receiveProof` in request.ts. */
  receiveSecret: Uint8Array
  receiveProof: string
  amount: string
}

/** The phone that gets paid. It reads the payer's hand but never learns whose hand it is. */
export class PayeeSession extends Session<PayeeState> {
  readonly request: PaymentRequest
  #keys: SessionKeys
  #signature: string
  #channel: SecureChannel | null = null
  #challenge: string
  #looking = false

  constructor(link: Link, env: Environment, terms: PayeeTerms) {
    super(link, env, {step: 'waiting'})
    this.#keys = sessionKeys(env.random(32))
    this.#challenge = toHex(env.random(16))
    const signed = signRequest({
      requestId: toHex(env.random(16)),
      name: terms.name,
      to: terms.account,
      receiveKey: toHex(ed25519.getPublicKey(terms.receiveSecret)),
      receiveProof: terms.receiveProof,
      amount: terms.amount,
      asset: env.deployment.asset,
      contract: env.deployment.contract,
      networkPassphrase: env.deployment.networkPassphrase,
      sessionKey: toHex(this.#keys.publicKey),
      expiresAtMs: env.now() + REQUEST_LIFETIME_MS,
    }, terms.receiveSecret)
    this.request = signed.request
    this.#signature = signed.signature
    link.onMessage(bytes => this.#receive(bytes))
    link.onClose(() => {
      if (!['received', 'stopped'].includes(this.state.step)) {
        this.go({step: 'stopped', reason: OUT_OF_RANGE})
      }
    })
  }

  #send(payload: ToPayer) {
    this.link.send(concat(new Uint8Array([SEALED]), this.#channel!.seal(payload)))
  }

  /** A closed fist opened in front of our camera. Nothing about the hand is kept here. */
  release(palm: PalmCode, simulated: boolean) {
    if (this.state.step !== 'hand') return
    this.go({...this.state, step: 'checking'})
    this.#send({type: 'release', challenge: this.#challenge, palm, simulated})
  }

  cancel() {
    if (['received', 'stopped'].includes(this.state.step)) return
    if (this.#channel) this.#send({type: 'cancel'})
    this.go({step: 'stopped', reason: 'Request cancelled'})
    this.link.close()
  }

  #receive(bytes: Uint8Array) {
    try {
      if (bytes[0] === HELLO && !this.#channel) {
        this.#channel = new SecureChannel('payee', this.#keys, bytes.slice(1, 33))
        const offer = this.#channel.seal({request: this.request, signature: this.#signature})
        this.link.send(concat(new Uint8Array([OFFER]), this.#keys.publicKey, offer))
      } else if (bytes[0] === SEALED && this.#channel) {
        this.#handle(this.#channel.open(bytes.slice(1)) as ToPayee)
      } else {
        throw new Error('Unexpected message')
      }
    } catch (error) {
      if (!['received', 'stopped'].includes(this.state.step)) {
        this.go({step: 'stopped', reason: message(error)})
        this.link.close()
      }
    }
  }

  #handle(incoming: ToPayee) {
    const state = this.state
    if (incoming.type === 'select' && state.step === 'waiting' && !this.#looking) this.#select(incoming)
    else if (incoming.type === 'armed' && state.step === 'joined') {
      this.go({...state, step: 'hand', retry: false})
    } else if (incoming.type === 'hand' && state.step === 'checking' && !incoming.matched) {
      this.go({...state, step: 'hand', retry: true})
    } else if (incoming.type === 'cancel' && state.step !== 'received') {
      this.go({step: 'stopped', reason: 'The payer cancelled'})
    } else if (incoming.type === 'claim' && state.step === 'checking') {
      this.#claim(incoming, state)
    }
  }

  #select(incoming: Extract<ToPayee, {type: 'select'}>) {
    try {
      const proof = deviceProof(this.#channel!, paymentId(this.request))
      if (!ed25519.verify(fromHex(incoming.proof), proof, fromHex(incoming.deviceKey), {zip215: false})) {
        throw new Error('This phone does not control that reserve')
      }
      try {
        this.#join(incoming)
      } catch (reason) {
        if (!this.env.refresh) throw reason
        // Our copy of the list may be older than their money. Look once more before saying no.
        this.#looking = true
        void this.env.refresh().catch(() => {}).then(() => {
          if (this.state.step !== 'waiting') return
          try {
            this.#join(incoming)
          } catch (error) {
            this.#refuse(message(error))
          }
        })
      }
    } catch (error) {
      this.#refuse(message(error))
    }
  }

  #join(incoming: Extract<ToPayee, {type: 'select'}>) {
    const reserve = this.env.wallet.checkPayer(
      incoming.reserveId, incoming.deviceKey, this.request.amount, this.env.now())
    this.go({step: 'joined', payer: String(incoming.name).slice(0, 40), reserve})
    this.#send({type: 'ready', challenge: this.#challenge})
  }

  #refuse(reason: string) {
    this.#send({type: 'refuse', reason})
    this.go({step: 'stopped', reason})
  }

  #claim(incoming: Extract<ToPayee, {type: 'claim'}>, state: Extract<PayeeState, {step: 'checking'}>) {
    const {claim} = incoming.signed
    const {reserve} = state
    const expected = {
      reserveId: reserve.id, paymentId: paymentId(this.request), to: this.request.to,
      amount: parseAmount(this.request.amount).toString(), expiresAt: reserve.claimDeadline,
    }
    const sameTerms = Object.entries(expected)
      .every(([field, value]) => claim[field as keyof typeof claim] === value)
    if (!sameTerms || !verifyClaim(this.env.deployment, incoming.signed, reserve.deviceKey)) {
      throw new Error('The payment did not match your request, so it was refused')
    }
    this.env.wallet.addIncoming({
      paymentId: claim.paymentId, name: state.payer, from: reserve.owner, amount: claim.amount,
      createdAtMs: this.env.now(), signed: incoming.signed, simulatedHand: incoming.simulatedHand === true,
    })
    this.go({step: 'received', payer: state.payer, paymentId: claim.paymentId})
    this.#send({type: 'saved', paymentId: claim.paymentId})
  }
}
