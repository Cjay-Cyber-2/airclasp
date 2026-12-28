import {ed25519} from '@noble/curves/ed25519.js'
import {Chain, ChainError, ContractError, type Network} from '../chain/chain.ts'
import {sync} from '../chain/sync.ts'
import {fromHex, toHex} from '../core/bytes.ts'
import {buildTemplate, type PalmCode, type PalmTemplate} from '../core/palm.ts'
import {PayeeSession, PayerSession, type Environment, type Link} from '../core/protocol.ts'
import {paymentId, type PaymentRequest} from '../core/request.ts'
import {Wallet} from '../core/wallet.ts'
import type {Peer, Platform} from './platform.ts'

export const START_BALANCE = '200'
const RESERVE_DAYS = 7
const DAY_MS = 86_400_000

export const suffix = (account: string) => account.slice(-4)

/** One person's phone: its keys, its money and its link to other phones. No screens here. */
export class Phone {
  readonly wallet: Wallet
  readonly chain: Chain
  readonly platform: Platform
  readonly #network: Network
  #accountSecret: Uint8Array | null = null
  #deviceSecret: Uint8Array | null = null
  #template: PalmTemplate | null = null
  #syncing: Promise<void> | null = null

  constructor(platform: Platform, network: Network) {
    this.platform = platform
    this.#network = network
    this.wallet = new Wallet(platform.store)
    this.chain = new Chain(network, () => platform.online())
  }

  get hasPalm() { return this.#template !== null }

  async load() {
    const [account, device, palm] = await Promise.all(
      (['account', 'device', 'palm'] as const).map(name => this.platform.secrets.get(name)))
    this.#accountSecret = account ? fromHex(account) : null
    this.#deviceSecret = device ? fromHex(device) : null
    this.#template = palm ? JSON.parse(palm) as PalmTemplate : null
  }

  /** Keys are saved before the network is touched, so a retry carries on with the same account. */
  async createWallet(name: string) {
    if (!this.#accountSecret) {
      const secret = this.platform.random(32)
      await this.platform.secrets.set('account', toHex(secret))
      this.#accountSecret = secret
    }
    const {value: account} = await this.chain.createAccount(this.#accountSecret, START_BALANCE)
    this.wallet.setProfile(name.trim(), account)
    await this.sync()
  }

  async enroll(palms: PalmCode[]) {
    const template = buildTemplate(palms, Date.now())
    if (!await this.platform.unlock('Save your palm on this phone')) throw new Error('Your palm was not saved')
    await this.platform.secrets.set('palm', JSON.stringify(template))
    this.#template = template
  }

  async forgetPalm() {
    if (!await this.platform.unlock('Remove this palm from Airclasp')) throw new Error('Palm removal cancelled')
    await this.platform.secrets.removePalm()
    this.#template = null
  }

  /** Lock money for offline use, or add to a reserve that is still open. `units` are atomic. */
  async addFunds(units: string) {
    const {reserve} = this.wallet.state
    if (reserve && !reserve.closed && Date.now() < reserve.expiresAt * 1000) {
      await this.chain.topUp(this.#account(), reserve.id, units)
    } else if (reserve && !reserve.closed) {
      throw new Error('Take back your old reserve first')
    } else {
      // A device key belongs to one reserve for ever, so each reserve gets a new one.
      const secret = this.platform.random(32)
      await this.platform.secrets.set('device', toHex(secret))
      this.#deviceSecret = secret
      this.wallet.setReserve(null)
      const expiresAt = Math.floor((Date.now() + RESERVE_DAYS * DAY_MS) / 1000)
      await this.chain.openReserve(this.#account(), this.#deviceKey()!, units, expiresAt)
    }
    await this.sync()
  }

  async takeBack() {
    await this.chain.refund(this.#account(), this.wallet.state.reserve!.id)
    await this.sync()
  }

  /** Runs once at a time. A second caller waits for the run already going. */
  sync(): Promise<void> {
    this.#syncing ??= (async () => {
      // A claim can arrive while we await the ledger. Pick up new work before resolving.
      let changed: boolean
      const ids = () => [...this.wallet.state.incoming.map(p => p.paymentId),
        ...this.wallet.state.outgoing.filter(p => p.delivery === 'delivered').map(p => p.paymentId)]
      do {
        const before = new Set(ids())
        await sync(this.chain, this.wallet, this.#account(), this.#deviceKey(), Date.now)
        changed = ids().some(id => !before.has(id))
      } while (changed && this.platform.online())
    })().finally(() => { this.#syncing = null })
    return this.#syncing
  }

  /** Cash in our own payment for the recipient. Anyone may do this, and it only ever pays them. */
  async deliver(id: string) {
    const payment = this.wallet.state.outgoing.find(entry => entry.paymentId === id)!
    try {
      const {tx} = await this.chain.redeem(this.#account(), payment.signed!)
      this.wallet.markPaid(id, tx)
    } catch (error) {
      if (!(error instanceof ChainError) || error.code !== ContractError.AlreadyPaid) throw error
      this.wallet.markPaid(id, null)
    }
  }

  receive(link: Link, amount: string): PayeeSession {
    const {name, account} = this.wallet.state
    return new PayeeSession(link, this.#environment(), {
      name, account: account!, accountSecret: this.#account(), amount,
    })
  }

  pay(link: Link): PayerSession { return new PayerSession(link, this.#environment()) }

  select(session: PayerSession, amount: string) { session.select(amount, this.#deviceSecret!) }

  /** The phone's own lock guards every payment. The palm alone can never sign. */
  async authorize(session: PayerSession, request: PaymentRequest): Promise<boolean> {
    const terms = paymentId(request)
    if (!await this.platform.unlock(`Pay ${request.name} ${request.amount} USDC`)) return false
    session.approve(terms, {template: this.#template!, deviceSecret: this.#deviceSecret!.slice()})
    return true
  }

  get card(): Omit<Peer, 'id'> {
    return {name: this.wallet.state.name, suffix: suffix(this.wallet.state.account!)}
  }

  #account(): Uint8Array {
    if (!this.#accountSecret) throw new Error('Set up your wallet first')
    return this.#accountSecret
  }

  #deviceKey(): string | null {
    return this.#deviceSecret && toHex(ed25519.getPublicKey(this.#deviceSecret))
  }

  #environment(): Environment {
    return {deployment: this.#network, wallet: this.wallet, now: Date.now, random: this.platform.random}
  }
}
