// Runs the app's own payment code against Stellar testnet, start to finish, and writes
// what happened to docs/testnet-run.json. While "offline", every network call throws.
// The two phones are linked in memory and the hand is drawn. No radio or camera is tested.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {ed25519} from '@noble/curves/ed25519.js'
import {Keypair} from '@stellar/stellar-sdk'
import {parseAmount} from '../src/airlock.ts'
import {Chain, ChainError, ContractError, keySigner, type Network, type Signer} from '../src/chain/chain.ts'
import {sync} from '../src/chain/sync.ts'
import {toHex} from '../src/core/bytes.ts'
import {memoryLink} from '../src/core/memory-link.ts'
import {buildTemplate, describePalm, type PalmCode} from '../src/core/palm.ts'
import {PayeeSession, PayerSession} from '../src/core/protocol.ts'
import {paymentId} from '../src/core/request.ts'
import {drawPalm, handPoints} from '../src/core/synthetic-hand.ts'
import {Wallet, formatUnits} from '../src/core/wallet.ts'

const network = JSON.parse(readFileSync('src/deployment.json', 'utf8')) as Network
const deployed = JSON.parse(readFileSync('../docs/testnet-deployment.json', 'utf8'))
const steps: {step: string; result: string; tx?: string}[] = []
const log = (step: string, result: string, tx?: string) => {
  steps.push({step, result, ...(tx ? {tx} : {})})
  console.log(`${step}: ${result}${tx ? ` ${tx}` : ''}`)
}
const units = (amount: string) => parseAmount(amount).toString()
const random = (size: number) => new Uint8Array(randomBytes(size))
const now = () => Date.now()
const refusedWith = (expected: number) => (error: unknown) => error instanceof ChainError && error.code === expected

type Phone = {
  name: string; data: Map<string, string>; wallet: Wallet; secret: Uint8Array; signer: Signer; account: string
  deviceSecret: Uint8Array; deviceKey: string; chain: Chain
}

function phone(name: string, copyOf?: Phone): Phone {
  const data = new Map<string, string>(copyOf?.data)
  const wallet = new Wallet({get: key => data.get(key) ?? null, set: (key, value) => void data.set(key, value)})
  const secret = copyOf?.secret ?? random(32)
  const account = Keypair.fromRawEd25519Seed(secret).publicKey()
  if (!copyOf) {
    wallet.setName(name)
    wallet.connect('airclasp', account, '')
  }
  const deviceSecret = copyOf?.deviceSecret ?? random(32)
  return {
    name, data, wallet, secret, signer: keySigner(secret, network.networkPassphrase), account, deviceSecret, chain: new Chain(network),
    deviceKey: toHex(ed25519.getPublicKey(deviceSecret)),
  }
}

const size = {width: 480, height: 640}
const hand = (angle: number): PalmCode => ({
  hand: 'right', cells: [describePalm(drawPalm(1, size, {angle}), handPoints('open', size, {angle}))],
})
const template = buildTemplate([hand(0), hand(0.05), hand(-0.05)], now())

function payOffline(payer: Phone, payee: Phone, amount: string) {
  const [a, b] = memoryLink()
  const shared = {deployment: network, now, random}
  const receiving = new PayeeSession(b, {...shared, wallet: payee.wallet}, {
    name: payee.name, account: payee.account, receiveSecret: payee.secret, receiveProof: '', amount,
  })
  const paying = new PayerSession(a, {...shared, wallet: payer.wallet})
  paying.select(amount, payer.deviceSecret)
  if (paying.state.step === 'stopped') throw new Error(paying.state.reason)
  paying.approve(paymentId(receiving.request), {template, deviceSecret: payer.deviceSecret.slice()})
  assert.ok(paying.grab(hand(0.08), true))
  receiving.release(hand(-0.08), true)
  assert.equal(paying.state.step, 'delivered')
  assert.equal(receiving.state.step, 'received')
}
const bring = (p: Phone) => sync(p.chain, p.wallet, p.signer, p.deviceKey, now)
const own = async (p: Phone) => formatUnits((await p.chain.balance(p.account)).usdc)

const [cjay, ada, bolu] = [phone('Cjay'), phone('Ada'), phone('Bolu')]
await Promise.all([cjay, ada, bolu].map(async p => {
  const amount = p === cjay ? '200' : '1'
  await p.chain.ensureAccount(p.account)
  const {tx} = await p.chain.getTestUsdc(p.signer, amount)
  log(`${p.name} gets a testnet account`, `${amount} test USDC`, tx)
}))
const opened = await cjay.chain.openReserve(cjay.signer, cjay.deviceKey, units('100'), Math.floor(now() / 1000) + 7 * 86400)
log('Cjay locks an offline reserve', `100 USDC in reserve ${opened.value}`, opened.tx)
await Promise.all([cjay, ada, bolu].map(bring))
assert.equal(cjay.wallet.state.reserve?.id, opened.value.toString())

const realFetch = globalThis.fetch
let attempts = 0
globalThis.fetch = async () => { attempts++; throw new Error('offline') }
const copy = phone('Cjay', cjay)
payOffline(cjay, ada, '15')
payOffline(cjay, ada, '15')
payOffline(cjay, bolu, '20')
assert.throws(() => payOffline(cjay, bolu, '51'), /Insufficient/)
log('Offline: Cjay pays Ada 15, Ada 15 again, then Bolu 20', `accepted, ${formatUnits(cjay.wallet.available(now()))} USDC left to promise`)
log('Offline: Cjay tries 51 more', 'blocked on the phone, nothing signed')
payOffline(copy, bolu, '80')
log('Offline: a copied phone promises Bolu 80 of the same money', 'accepted as pending, because offline phones cannot see each other')
assert.equal(attempts, 0)
globalThis.fetch = realFetch

await bring(ada)
for (const p of [...ada.wallet.state.incoming].reverse()) {
  assert.equal(p.status, 'settled')
  log('Ada comes online', `${formatUnits(p.amount)} USDC settled`, p.tx!)
}
await bring(bolu)
const [forged, honest] = bolu.wallet.state.incoming
assert.deepEqual([honest.status, forged.status], ['settled', 'overdrawn'])
log('Bolu comes online', '20.00 USDC settled', honest.tx!)
log('Bolu’s copied-phone claim', '80.00 USDC not paid, proof of overspending recorded', forged.tx!)
assert.equal(await own(ada), '31.00')
assert.equal(await own(bolu), '21.00')
log('Balances', 'Ada 31.00 USDC, Bolu 21.00 USDC')

await assert.rejects(bolu.chain.redeem(bolu.signer, ada.wallet.state.incoming[0].signed), refusedWith(ContractError.AlreadyPaid))
log('Someone submits Ada’s claim again', 'refused by the contract')
await bring(cjay)
assert.ok(cjay.wallet.state.outgoing.every(p => p.settled))
assert.equal(cjay.wallet.state.reserve!.remaining, units('50'))
await bring(ada)
assert.throws(() => payOffline(cjay, ada, '5'), /overspent/)
log('Cjay tries to pay Ada again', 'refused offline, because the overspending is on record')

const short = new Chain({...network, contract: deployed.refundTestContract})
const spare = phone('Cjay')
const expiry = Math.floor(now() / 1000) + 20
const brief = await short.openReserve(cjay.signer, spare.deviceKey, units('10'), expiry)
await assert.rejects(short.refund(cjay.signer, brief.value.toString()), refusedWith(ContractError.ClaimWindowOpen))
log('Cjay asks for money back too early', 'refused by the contract')
await new Promise(done => setTimeout(done, Math.max(0, (expiry + 20) * 1000 - now())))
const refunded = await short.refund(cjay.signer, brief.value.toString())
assert.equal(refunded.value.toString(), units('10'))
log('Cjay asks again after the claim deadline', '10.00 USDC returned', refunded.tx)

writeFileSync('../docs/testnet-run.json', JSON.stringify({
  ranAt: new Date().toISOString(), contract: network.contract, refundTestContract: deployed.refundTestContract,
  note: 'Real testnet transactions. The phones were linked in memory and the hand was drawn by code.', steps,
}, null, 2) + '\n')
