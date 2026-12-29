import {ed25519} from '@noble/curves/ed25519.js'
import {Chain, keySigner, type Network, type Signer} from '../chain/chain.ts'
import {sync} from '../chain/sync.ts'
import {fromHex, toHex} from '../core/bytes.ts'
import {buildTemplate, PALM_VERSION, type PalmCode, type PalmTemplate} from '../core/palm.ts'
import {PinGuard, sealPin} from '../core/pin.ts'
import {PayeeSession, PayerSession, type Environment, type Link} from '../core/protocol.ts'
import {mayReceive, paymentId, receiveMessage, type PaymentRequest} from '../core/request.ts'
import {Wallet, type WalletKind} from '../core/wallet.ts'
import type {Peer, Platform, WalletApp} from './platform.ts'

export const START_BALANCE = '200'
const RESERVE_DAYS = 7
const DAY_MS = 86_400_000
/** Shorter than the time the paying phone waits for an answer. */
const LOOK_UP_MS = 9_000

export const suffix = (account: string) => account.slice(-4)

/** One person's phone: its keys, its money and its link to other phones. No screens here. */
export class Phone {
  readonly wallet: Wallet
  readonly chain: Chain
  readonly platform: Platform
  readonly #network: Network
  readonly #guard: PinGuard
  /** This phone's own Stellar key. It pays network fees, and it is the account of the built-in wallet. */
  #phoneSecret: Uint8Array | null = null
  /** Reserve keys by account, so changing wallets and back keeps the money set aside usable. */
  #deviceKeys: Record<string, string> = {}
  #template: PalmTemplate | null = null
  #pin: string | null = null
  #syncing: Promise<void> | null = null

  constructor(platform: Platform, network: Network) {
    this.platform = platform
    this.#network = network
    this.#guard = new PinGuard(platform.store)
    this.wallet = new Wallet(platform.store)
    this.chain = new Chain(network, () => platform.online())
  }

  get hasPalm() { return this.#template !== null }
  get hasPin() { return this.#pin !== null }

  async load() {
    const [phone, device, palm, pin] = await Promise.all(
      (['account', 'device', 'palm', 'pin'] as const).map(name => this.platform.secrets.get(name)))
    this.#phoneSecret = phone ? fromHex(phone) : null
    const {account} = this.wallet.state
    this.#deviceKeys = !device ? {} : device.startsWith('{') ? JSON.parse(device) as Record<string, string>
      : account ? {[account]: device} : {}
    this.#template = palm ? readTemplate(palm) : null
    this.#pin = pin
  }

  // The app's own PIN

  async setPin(pin: string) {
    const sealed = sealPin(pin, this.platform.random(16))
    await this.platform.secrets.set('pin', sealed)
    this.#guard.reset()
    this.#pin = sealed
  }

  /** Throws a plain reason when it is wrong. */
  checkPin(pin: string) {
    if (!this.#pin) throw new Error('Set your PIN first')
    this.#guard.check(this.#pin, pin, Date.now())
  }

  // The wallet

  /**
   * Connect a wallet, or change to another one. The phone's key is saved before the network
   * is touched, so a retry carries on with the same account.
   */
  async connect(kind: WalletKind, say: (step: string) => void = () => {}) {
    const helper = keySigner(await this.#makePhoneKey(), this.#network.networkPassphrase)
    if (kind === 'airclasp') {
      say('Making your account on Stellar')
      await this.chain.ensureAccount(helper.address)
      if ((await this.chain.balance(helper.address)).usdc === '0') {
        say('Adding test USDC')
        await this.chain.getTestUsdc(helper, START_BALANCE)
      }
      this.wallet.connect('airclasp', helper.address, '')
    } else {
      const app = this.#walletApp()
      say('Your wallet should open now. Approve the connection there, then come back here')
      const account = await app.connect(kind === 'other')
      say('Checking your account on Stellar')
      await Promise.all([this.chain.ensureAccount(account), this.chain.ensureAccount(helper.address)])
      say('One more yes in your wallet, so this phone can receive for you')
      const key = this.#phoneKey()
      const proof = await app.signText(account, receiveMessage(account, key))
      if (!mayReceive(account, key, proof)) throw new Error('Your wallet signed with a different account. Try again')
      this.wallet.connect(kind, account, proof)
      // Stellar turns away USDC sent to an account that never agreed to hold it, so settle that now.
      if ((await this.chain.holdings(account)).usdc === null) {
        say('Last yes in your wallet: let your account hold test USDC, with some to start')
        await this.chain.getTestUsdc(this.#signer(), START_BALANCE)
      }
    }
    await this.sync()
  }

  /** The built-in wallet asks for the PIN before money moves. A wallet app asks its owner itself. */
  #approve(pin: string | null) {
    if (this.wallet.state.kind === 'airclasp') this.checkPin(pin ?? '')
  }

  async getTestUsdc(amount: string) {
    await this.chain.getTestUsdc(this.#signer(), amount)
    await this.sync()
  }

  async sendOnline(to: string, amount: string, pin: string | null): Promise<string> {
    this.#approve(pin)
    if ((await this.chain.holdings(to)).usdc === null) throw new Error('That account cannot hold this test USDC yet, so nothing was sent')
    const {tx} = await this.chain.sendOnline(this.#signer(), to, amount)
    await this.sync().catch(() => {})
    return tx
  }

  // The palm

  async enroll(palms: PalmCode[]) {
    const template = buildTemplate(palms, Date.now())
    await this.platform.secrets.set('palm', JSON.stringify(template))
    this.#template = template
  }

  async forgetPalm() {
    await this.platform.secrets.remove('palm')
    this.#template = null
  }

  // The offline reserve

  /** Lock money for offline use, or add to a reserve that is still open. `units` are atomic. */
  async addFunds(units: string, pin: string | null) {
    this.#approve(pin)
    const {reserve} = this.wallet.state
    if (reserve && !reserve.closed && Date.now() < reserve.expiresAt * 1000) {
      await this.chain.topUp(this.#signer(), reserve.id, units)
    } else if (reserve && !reserve.closed) {
      throw new Error('Take back your old reserve first')
    } else {
      // A device key belongs to one reserve for ever, so each reserve gets a new one.
      const secret = this.platform.random(32)
      this.#deviceKeys = {...this.#deviceKeys, [this.wallet.state.account!]: toHex(secret)}
      await this.platform.secrets.set('device', JSON.stringify(this.#deviceKeys))
      this.wallet.setReserve(null)
      const expiresAt = Math.floor((Date.now() + RESERVE_DAYS * DAY_MS) / 1000)
      await this.chain.openReserve(this.#signer(), this.#deviceKey()!, units, expiresAt)
    }
    await this.sync()
  }

  async takeBack() {
    await this.chain.refund(this.#signer(), this.wallet.state.reserve!.id)
    await this.sync()
  }

  /** Runs once at a time. A second caller waits for the run already going. */
  sync(): Promise<void> {
    this.#syncing ??= (async () => {
      const helper = keySigner(this.#phoneSecret!, this.#network.networkPassphrase)
      // A claim can arrive while we await the ledger. Pick up new work before resolving.
      let count: number
      do {
        count = this.wallet.state.incoming.length
        await sync(this.chain, this.wallet, helper, this.#deviceKey(), Date.now)
      } while (this.wallet.state.incoming.length > count && this.platform.online())
    })().finally(() => { this.#syncing = null })
    return this.#syncing
  }

  /** Only the public list, so someone waiting to be paid is not held up by anything else. */
  async refreshReserves() {
    const startedAtMs = Date.now()
    const listings = await Promise.race([
      this.chain.listReserves(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Stellar took too long to answer')), LOOK_UP_MS)),
    ])
    this.wallet.setListings(listings, startedAtMs)
  }

  // Nearby payments

  receive(link: Link, amount: string): PayeeSession {
    const {name, account, receiveProof} = this.wallet.state
    return new PayeeSession(link, this.#environment(), {
      name, account: account!, receiveSecret: this.#phoneSecret!, receiveProof, amount,
    })
  }

  pay(link: Link): PayerSession { return new PayerSession(link, this.#environment()) }

  select(session: PayerSession, amount: string) { session.select(amount, this.#deviceSecret()!) }

  /** The PIN approves these exact terms. The palm alone can never sign. */
  authorize(session: PayerSession, request: PaymentRequest, pin: string) {
    const terms = paymentId(request)
    this.checkPin(pin)
    session.approve(terms, {template: this.#template!, deviceSecret: this.#deviceSecret()!})
  }

  get card(): Omit<Peer, 'id'> {
    return {name: this.wallet.state.name, suffix: suffix(this.wallet.state.account!)}
  }

  async #makePhoneKey(): Promise<Uint8Array> {
    if (!this.#phoneSecret) {
      const secret = this.platform.random(32)
      await this.platform.secrets.set('account', toHex(secret))
      this.#phoneSecret = secret
    }
    return this.#phoneSecret
  }

  #phoneKey() { return toHex(ed25519.getPublicKey(this.#phoneSecret!)) }

  #walletApp(): WalletApp {
    const {freighter} = this.platform
    if ('unavailable' in freighter) throw new Error(freighter.unavailable)
    return freighter
  }

  /** Whoever may move money out of the account: this phone, or the connected wallet. */
  #signer(): Signer {
    const {kind, account} = this.wallet.state
    if (kind === 'airclasp') return keySigner(this.#phoneSecret!, this.#network.networkPassphrase)
    const app = this.#walletApp()
    return {address: account!, sign: transaction => app.sign(account!, transaction)}
  }

  #deviceSecret(): Uint8Array | null {
    const hex = this.#deviceKeys[this.wallet.state.account ?? '']
    return hex ? fromHex(hex) : null
  }

  #deviceKey(): string | null {
    const secret = this.#deviceSecret()
    return secret && toHex(ed25519.getPublicKey(secret))
  }

  #environment(): Environment {
    return {
      deployment: this.#network, wallet: this.wallet, now: Date.now, random: this.platform.random,
      refresh: () => this.refreshReserves(),
    }
  }
}

/** A palm saved by an older version used another code, so it has to be read again. */
function readTemplate(text: string): PalmTemplate | null {
  const template = JSON.parse(text) as PalmTemplate
  return template.version === PALM_VERSION ? template : null
}
