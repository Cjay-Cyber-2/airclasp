import {
  Account, Asset, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk'
import {fromHex, toHex} from '../core/bytes.ts'
import type {Deployment, SignedClaim} from '../core/claim.ts'
import type {ReserveListing} from '../core/wallet.ts'

export type Network = Deployment & {rpcUrl: string; explorerUrl: string; token: string}

/** Error numbers in contracts/reserve/src/lib.rs. */
export const ContractError = {
  DeviceKeyInUse: 3, ReserveClosed: 5, ClaimExpired: 6, AlreadyPaid: 7,
  InsufficientReserve: 8, ClaimWindowOpen: 9, ReserveCoversClaim: 10, AlreadyReported: 11,
} as const

export class ChainError extends Error {
  readonly code: number | null
  constructor(message: string, code: number | null = null) {
    super(message)
    this.code = code
  }
}

/** Whoever holds an account's key: this phone, or a wallet app that asks its owner. */
export interface Signer {
  address: string
  /** Takes and returns a transaction as XDR text. */
  sign(transaction: string): Promise<string>
}

export function keySigner(secret: Uint8Array, networkPassphrase: string): Signer {
  const keypair = Keypair.fromRawEd25519Seed(secret)
  return {address: keypair.publicKey(), sign: async transaction => {
    const tx = TransactionBuilder.fromXDR(transaction, networkPassphrase)
    tx.sign(keypair)
    return tx.toXDR()
  }}
}

export type Receipt<T> = {value: T; tx: string}

const PAGE = 50
/** Long enough for someone to read and approve in their wallet app. */
const TIMEOUT_SECS = 300
const code = (text: string) => {
  const found = /Error\(Contract, #(\d+)\)/.exec(text)
  return found ? Number(found[1]) : null
}
const u64 = (value: string | number) => nativeToScVal(BigInt(value), {type: 'u64'})
const i128 = (value: string) => nativeToScVal(BigInt(value), {type: 'i128'})
const bytes = (hex: string) => nativeToScVal(fromHex(hex), {type: 'bytes'})
const claimArgs = ({claim, signature}: SignedClaim) => [
  nativeToScVal({
    amount: BigInt(claim.amount), expires_at: BigInt(claim.expiresAt), payment_id: fromHex(claim.paymentId),
    reserve_id: BigInt(claim.reserveId), to: claim.to,
  }, {type: {
    amount: ['symbol', 'i128'], expires_at: ['symbol', 'u64'], payment_id: ['symbol', 'bytes'],
    reserve_id: ['symbol', 'u64'], to: ['symbol', 'address'],
  }}),
  bytes(signature),
]

type RawListing = {
  overdrafts: number
  reserve: {
    id: bigint; owner: string; device_key: Uint8Array; deposited: bigint; remaining: bigint
    expires_at: bigint; claim_deadline: bigint; closed: boolean
  }
}

const listing = ({overdrafts, reserve}: RawListing): ReserveListing => ({
  id: reserve.id.toString(), owner: reserve.owner, deviceKey: toHex(reserve.device_key),
  deposited: reserve.deposited.toString(), remaining: reserve.remaining.toString(),
  expiresAt: Number(reserve.expires_at), claimDeadline: Number(reserve.claim_deadline),
  closed: reserve.closed, overdrafts,
})

/** Every call the app makes to Stellar. Nothing here is needed while paying offline. */
export class Chain {
  readonly network: Network
  readonly #server: rpc.Server
  readonly #online: () => boolean
  readonly #contract: Contract
  readonly asset: Asset
  #queue: Promise<unknown> = Promise.resolve()

  constructor(network: Network, online: () => boolean = () => true) {
    this.network = network
    this.#online = online
    this.#server = new rpc.Server(network.rpcUrl, {allowHttp: network.rpcUrl.startsWith('http://')})
    this.#contract = new Contract(network.contract)
    const [name, issuer] = network.asset.split(':')
    this.asset = new Asset(name, issuer)
  }

  /** Every request goes through here, so a phone with its internet off cannot reach Stellar. */
  get server(): rpc.Server {
    if (!this.#online()) throw new ChainError('This needs the internet. Turn it on and try again')
    return this.#server
  }

  txUrl(hash: string) { return `${this.network.explorerUrl}/tx/${hash}` }
  accountUrl(account: string) { return `${this.network.explorerUrl}/account/${account}` }

  /** Free test XLM from Stellar's test faucet, for an account that does not exist yet. */
  async ensureAccount(account: string) {
    const exists = await this.server.getAccount(account).then(() => true, () => false)
    if (!exists) await this.server.fundAddress(account)
  }

  /** Swap free test XLM for test USDC. The first time, this also lets the account hold USDC. */
  getTestUsdc(signer: Signer, amount: string): Promise<Receipt<void>> {
    return this.#submit(signer, [
      Operation.changeTrust({asset: this.asset}),
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(), sendMax: '5000', destination: signer.address,
        destAsset: this.asset, destAmount: amount, path: [],
      }),
    ], () => undefined)
  }

  /** Ordinary online payment from the account, outside any reserve. */
  sendOnline(signer: Signer, to: string, amount: string): Promise<Receipt<void>> {
    return this.#submit(signer, [Operation.payment({destination: to, asset: this.asset, amount})], () => undefined)
  }

  /** What the account holds, in atomic units. `usdc` is null until the account has agreed to hold USDC. */
  async holdings(account: string): Promise<{usdc: string | null; xlm: string}> {
    const accountId = Keypair.fromPublicKey(account).xdrAccountId()
    // The SDK's own balance call answers "not found" for a lost connection too, so read the entries here.
    const {entries} = await this.server.getLedgerEntries(
      xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId})),
      xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({accountId, asset: this.asset.toTrustLineXdrObject()})),
    )
    let usdc: string | null = null
    let xlm = '0'
    for (const {val} of entries) {
      if (val.type === 'trustline') usdc = val.value.balance.toString()
      if (val.type === 'account') xlm = val.value.balance.toString()
    }
    return {usdc, xlm}
  }

  async balance(account: string): Promise<{usdc: string; xlm: string}> {
    const {usdc, xlm} = await this.holdings(account)
    return {usdc: usdc ?? '0', xlm}
  }

  async listReserves(): Promise<ReserveListing[]> {
    const all: ReserveListing[] = []
    for (;;) {
      const page = await this.#read<RawListing[]>('list_reserves', u64(all.length + 1), nativeToScVal(PAGE, {type: 'u32'}))
      all.push(...page.map(listing))
      if (page.length < PAGE) return all
    }
  }

  openReserve(signer: Signer, deviceKey: string, amount: string, expiresAt: number): Promise<Receipt<bigint>> {
    const owner = nativeToScVal(signer.address, {type: 'address'})
    return this.#invoke(signer, 'open', owner, bytes(deviceKey), i128(amount), u64(expiresAt))
  }

  topUp(signer: Signer, id: string, amount: string): Promise<Receipt<bigint>> {
    return this.#invoke(signer, 'top_up', u64(id), i128(amount))
  }

  refund(signer: Signer, id: string): Promise<Receipt<bigint>> {
    return this.#invoke(signer, 'refund', u64(id))
  }

  redeem(signer: Signer, signed: SignedClaim): Promise<Receipt<bigint>> {
    return this.#invoke(signer, 'redeem', ...claimArgs(signed))
  }

  reportOverdraft(signer: Signer, signed: SignedClaim): Promise<Receipt<number>> {
    return this.#invoke(signer, 'report_overdraft', ...claimArgs(signed))
  }

  isPaid(reserveId: string, paymentId: string): Promise<boolean> {
    return this.#read('is_paid', u64(reserveId), bytes(paymentId))
  }

  async #read<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
    // Reads are simulated, so any well-formed source account will do.
    const source = new Account(this.asset.getIssuer()!, '0')
    const tx = new TransactionBuilder(source, {fee: BASE_FEE, networkPassphrase: this.network.networkPassphrase})
      .addOperation(this.#contract.call(method, ...args)).setTimeout(TIMEOUT_SECS).build()
    const result = await this.server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(result)) throw new ChainError(result.error, code(result.error))
    return scValToNative(result.result!.retval) as T
  }

  #invoke<T>(signer: Signer, method: string, ...args: xdr.ScVal[]): Promise<Receipt<T>> {
    return this.#submit(signer, [this.#contract.call(method, ...args)], value => scValToNative(value!) as T, true)
  }

  /** One at a time, so two transactions never reuse a sequence number. */
  #submit<T>(
    signer: Signer, operations: xdr.Operation[], read: (value?: xdr.ScVal) => T, soroban = false,
  ): Promise<Receipt<T>> {
    const next = this.#queue.catch(() => undefined).then(() => this.#send(signer, operations, read, soroban))
    this.#queue = next
    return next
  }

  async #send<T>(
    signer: Signer, operations: xdr.Operation[], read: (value?: xdr.ScVal) => T, soroban: boolean,
  ): Promise<Receipt<T>> {
    const account = await this.server.getAccount(signer.address)
    const builder = new TransactionBuilder(account, {
      fee: String(Number(BASE_FEE) * 10), networkPassphrase: this.network.networkPassphrase,
    })
    for (const operation of operations) builder.addOperation(operation)
    let tx = builder.setTimeout(TIMEOUT_SECS).build()
    if (soroban) {
      const simulated = await this.server.simulateTransaction(tx)
      if (rpc.Api.isSimulationError(simulated)) throw new ChainError(simulated.error, code(simulated.error))
      tx = rpc.assembleTransaction(tx, simulated).build()
    }
    const signed = TransactionBuilder.fromXDR(await signer.sign(tx.toXDR()), this.network.networkPassphrase)
    if (toHex(signed.hash()) !== toHex(tx.hash())) throw new ChainError('Your wallet changed the transaction, so it was not sent')
    const sent = await this.server.sendTransaction(signed)
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
      throw new ChainError(`Stellar did not accept the transaction (${sent.status})`)
    }
    const done = await this.server.pollTransaction(sent.hash, {attempts: 40, sleepStrategy: () => 1000})
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new ChainError(done.status === rpc.Api.GetTransactionStatus.FAILED
        ? 'Stellar rejected the transaction' : 'Stellar has not confirmed the transaction yet')
    }
    return {value: read(done.returnValue), tx: sent.hash}
  }
}
