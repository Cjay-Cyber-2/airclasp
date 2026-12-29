import {parseAmount, preflight} from '../airlock.ts'
import {paymentId, type PaymentRequest} from './request.ts'
import type {SignedClaim} from './claim.ts'

/** Synchronous and durable: `set` returns only once the value is saved. */
export interface KeyValueStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

/** One reserve as the contract lists it. Amounts are atomic units in decimal strings. */
export type ReserveListing = {
  id: string
  owner: string
  deviceKey: string
  deposited: string
  remaining: string
  expiresAt: number
  claimDeadline: number
  closed: boolean
  overdrafts: number
}

export type Outgoing = {
  paymentId: string
  requestId: string
  reserveId: string
  name: string
  to: string
  amount: string
  createdAtMs: number
  signed: SignedClaim | null
  /** `unknown` means the claim may have left this phone but no receipt came back. */
  delivery: 'preparing' | 'unknown' | 'delivered'
  settledTx: string | null
  settled: boolean
}

export type Incoming = {
  paymentId: string
  name: string
  from: string
  amount: string
  createdAtMs: number
  signed: SignedClaim
  status: 'pending' | 'settled' | 'overdrawn' | 'expired'
  tx: string | null
  note: string | null
  simulatedHand: boolean
}

/** `airclasp` keeps the account's key on this phone. Any other wallet signs in its own app. */
export type WalletKind = 'airclasp' | 'freighter' | 'other'

export type WalletState = {
  version: 1
  name: string
  account: string | null
  kind: WalletKind
  /** The connected wallet's signed word that this phone may ask for payments. */
  receiveProof: string
  xlmBalance: string | null
  walletBalance: string | null
  reserve: ReserveListing | null
  listings: ReserveListing[]
  syncedAtMs: number | null
  outgoing: Outgoing[]
  incoming: Incoming[]
}

const EMPTY: WalletState = {
  version: 1, name: '', account: null, kind: 'airclasp', receiveProof: '', xlmBalance: null, walletBalance: null, reserve: null,
  listings: [], syncedAtMs: null, outgoing: [], incoming: [],
}

export const MAX_SNAPSHOT_AGE_MS = 24 * 60 * 60 * 1000
const STATE_KEY = 'wallet'

export const formatUnits = (units: bigint | string, places = 2): string => {
  const value = BigInt(units)
  const whole = value / 10_000_000n
  const fraction = (value % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
  return `${whole}.${fraction.padEnd(places, '0')}`
}

const sum = (amounts: string[]): bigint => amounts.reduce((total, amount) => total + BigInt(amount), 0n)

/**
 * Everything one phone knows about its money. Every change is saved before the method
 * returns, so a payment can never be sent without its debit already on disk.
 */
export class Wallet {
  #store: KeyValueStore
  #state: WalletState
  #listeners = new Set<() => void>()

  constructor(store: KeyValueStore) {
    this.#store = store
    const saved = store.get(STATE_KEY)
    this.#state = saved ? {...EMPTY, ...JSON.parse(saved) as WalletState} : EMPTY
    // A debit with no saved signature was interrupted before anything could be sent.
    const kept = this.#state.outgoing.filter(payment => payment.signed)
    if (kept.length !== this.#state.outgoing.length) this.#update({outgoing: kept})
  }

  get state(): WalletState { return this.#state }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #update(change: Partial<WalletState>) {
    const next = {...this.#state, ...change}
    this.#store.set(STATE_KEY, JSON.stringify(next))
    this.#state = next
    for (const listener of this.#listeners) listener()
  }

  setName(name: string) { this.#update({name}) }
  setProfile(name: string, account: string) { this.#update({name, account}) }

  /** Use another account. Payments already held stay, because they name the account they pay. */
  connect(kind: WalletKind, account: string, receiveProof: string) {
    const same = account === this.#state.account
    this.#update({kind, account, receiveProof, ...(same ? {} : {walletBalance: null, xlmBalance: null, reserve: null})})
  }
  setWalletBalance(usdc: string, xlm: string) { this.#update({walletBalance: usdc, xlmBalance: xlm}) }

  setReserve(reserve: ReserveListing | null) { this.#update({reserve}) }

  /** Replace this phone's copy of the public reserve list and refresh its own entry. */
  setListings(listings: ReserveListing[], syncedAtMs: number) {
    const own = this.#state.reserve
    const fresh = own && listings.find(entry => entry.id === own.id)
    this.#update({listings, syncedAtMs, ...(fresh ? {reserve: fresh} : {})})
  }

  /** What can still be promised offline: the deposit minus every claim ever signed on it. */
  available(nowMs: number): bigint {
    const {reserve, outgoing} = this.#state
    if (!reserve || reserve.closed || nowMs >= reserve.expiresAt * 1000) return 0n
    const committed = sum(outgoing.filter(p => p.reserveId === reserve.id).map(p => p.amount))
    const left = BigInt(reserve.deposited) - committed
    const cap = BigInt(reserve.remaining)
    return left <= 0n || cap <= 0n ? 0n : left < cap ? left : cap
  }

  pendingIn(): bigint {
    return sum(this.#state.incoming.filter(p => p.status === 'pending').map(p => p.amount))
  }

  /** The offline checks from airlock.ts against this phone's own ledger. Changes nothing. */
  check(request: PaymentRequest, amount: string, nowMs: number) {
    const {reserve, outgoing} = this.#state
    if (!reserve) throw new Error('Add funds to your offline reserve first')
    if (reserve.closed || nowMs >= reserve.expiresAt * 1000) throw new Error('Your offline reserve has expired')
    if (reserve.overdrafts > 0) throw new Error('This account has overspent a reserve. Sync and review your activity.')
    if (request.to === this.#state.account) throw new Error('You cannot pay yourself')
    return preflight(
      {requestId: request.requestId, recipient: request.to, assetId: request.asset, amount},
      {
        requestId: request.requestId, recipient: request.to, assetId: request.asset,
        amount: request.amount, expiresAtMs: request.expiresAtMs,
      },
      {
        assetId: request.asset,
        available: this.available(nowMs),
        validUntilMs: reserve.expiresAt * 1000,
        committedRequests: new Set(outgoing.map(payment => payment.requestId)),
      },
      nowMs,
    )
  }

  /**
   * Reserve the money, sign, and save the exact signed claim, in that order. All of it is
   * synchronous, so two payments can never read the same balance.
   */
  commit(request: PaymentRequest, amount: string, nowMs: number, sign: (claim: SignedClaim['claim']) => SignedClaim): Outgoing {
    const {units} = this.check(request, amount, nowMs)
    const reserve = this.#state.reserve!
    const debit: Outgoing = {
      paymentId: paymentId(request), requestId: request.requestId, reserveId: reserve.id,
      name: request.name, to: request.to, amount: units.toString(), createdAtMs: nowMs,
      signed: null, delivery: 'preparing', settledTx: null, settled: false,
    }
    this.#update({outgoing: [debit, ...this.#state.outgoing]})
    let signed: SignedClaim
    try {
      signed = sign({
        reserveId: reserve.id, paymentId: debit.paymentId, to: debit.to,
        amount: debit.amount, expiresAt: reserve.claimDeadline,
      })
    } catch (error) {
      this.#update({outgoing: this.#state.outgoing.filter(p => p.paymentId !== debit.paymentId)})
      throw error
    }
    return this.#outgoing(debit.paymentId, {signed, delivery: 'unknown'})
  }

  #outgoing(id: string, change: Partial<Outgoing>): Outgoing {
    let result: Outgoing | undefined
    const outgoing = this.#state.outgoing.map(payment =>
      payment.paymentId === id ? (result = {...payment, ...change}) : payment)
    if (!result) throw new Error('Unknown payment')
    this.#update({outgoing})
    return result
  }

  markDelivered(id: string) { this.#outgoing(id, {delivery: 'delivered'}) }
  markPaid(id: string, tx: string | null) {
    this.#outgoing(id, {settled: true, delivery: 'delivered', settledTx: tx})
  }

  /**
   * Decide whether a payer's reserve is good enough to accept offline, using this phone's
   * own copy of the public list. The payer's word is never used.
   */
  checkPayer(reserveId: string, deviceKey: string, amount: string, nowMs: number): ReserveListing {
    const {listings, syncedAtMs, incoming} = this.#state
    if (syncedAtMs === null || nowMs < syncedAtMs || nowMs - syncedAtMs > MAX_SNAPSHOT_AGE_MS) {
      throw new Error('Go online once to refresh the list of reserves')
    }
    const listing = listings.find(entry => entry.id === reserveId)
    if (!listing) throw new Error('The phone getting paid has not seen this set-aside money yet. On that phone, go online, press Sync now, then try again')
    if (listing.deviceKey !== deviceKey) throw new Error('This phone does not control that reserve')
    if (listing.closed || nowMs >= listing.expiresAt * 1000) throw new Error('The payer’s reserve has expired')
    if (listing.overdrafts > 0) throw new Error('This payer has overspent a reserve before')
    const held = sum(incoming
      .filter(p => p.status === 'pending' && p.signed.claim.reserveId === reserveId)
      .map(p => p.amount))
    if (BigInt(listing.remaining) - held < parseAmount(amount)) {
      throw new Error('The payer’s reserve is too small for this payment')
    }
    return listing
  }

  /** Save a received claim. Receiving the same claim twice changes nothing. */
  addIncoming(payment: Omit<Incoming, 'status' | 'tx' | 'note'>): void {
    if (this.#state.incoming.some(p => p.paymentId === payment.paymentId)) return
    this.#update({incoming: [{...payment, status: 'pending', tx: null, note: null}, ...this.#state.incoming]})
  }

  updateIncoming(id: string, change: Pick<Incoming, 'status'> & Partial<Pick<Incoming, 'tx' | 'note'>>) {
    this.#update({
      incoming: this.#state.incoming.map(p => p.paymentId === id ? {...p, ...change} : p),
    })
  }
}
