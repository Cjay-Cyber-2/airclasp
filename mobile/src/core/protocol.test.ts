import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {ed25519} from '@noble/curves/ed25519.js'
import {Networks, StrKey} from '@stellar/stellar-sdk'
import {toHex} from './bytes.ts'
import {claimMessage, signClaim, verifyClaim} from './claim.ts'
import {PacketReader, toPackets} from './framing.ts'
import {PayeeSession, PayerSession, type Environment, type Link} from './protocol.ts'
import {mayReceive, paymentId, receiveMessage, signText} from './request.ts'
import {SecureChannel, sessionKeys} from './session.ts'
import {buildTemplate, type PalmCode} from './palm.ts'
import {Wallet, type KeyValueStore, type ReserveListing} from './wallet.ts'
import {parseAmount} from '../airlock.ts'

const START = 1_800_000_000_000
const deployment = {
  networkPassphrase: Networks.TESTNET,
  contract: StrKey.encodeContract(new Uint8Array(32).fill(1)),
  asset: 'USDC:issuer',
}
const units = (amount: string) => parseAmount(amount).toString()
const memory = (): KeyValueStore & {data: Map<string, string>} => {
  const data = new Map<string, string>()
  return {data, get: key => data.get(key) ?? null, set: (key, value) => void data.set(key, value)}
}
const hand = (seed: number): PalmCode => {
  let state = seed
  let cells = ''
  for (let i = 0; i < 1024; i++) {
    state = (state * 1103515245 + 12345) % 2147483648
    cells += Math.floor(state / 2147483648 * 12).toString(12)
  }
  return {hand: 'right', cells: [cells]}
}
const own = hand(1)
const other = hand(2)

/** Two linked phones. `tap` sees every message and can drop it by returning false. */
function wire(tap: (from: 'payer' | 'payee', bytes: Uint8Array) => boolean = () => true) {
  const ends = (['payer', 'payee'] as const).map(name => {
    const message: ((bytes: Uint8Array) => void)[] = []
    const close: (() => void)[] = []
    return {name, message, close}
  })
  const link = (index: number): Link => ({
    send: bytes => {
      if (tap(ends[index].name, bytes)) for (const handler of ends[1 - index].message) handler(bytes)
    },
    onMessage: handler => void ends[index].message.push(handler),
    onClose: handler => void ends[index].close.push(handler),
    close: () => ends[1 - index].close.forEach(handler => handler()),
  })
  return {payer: link(0), payee: link(1), drop: () => ends.forEach(end => end.close.forEach(handler => handler()))}
}

function phone(name: string, seed: number, clock: {now: number}, store = memory(), walletApp = false) {
  const accountSecret = new Uint8Array(32).fill(seed)
  const deviceSecret = new Uint8Array(32).fill(seed + 100)
  const account = StrKey.encodeEd25519PublicKey(ed25519.getPublicKey(accountSecret))
  // With a wallet app, a separate phone key asks for payments and the wallet vouches for it once.
  const receiveSecret = walletApp ? new Uint8Array(32).fill(seed + 50) : accountSecret
  const receiveProof = walletApp
    ? signText(receiveMessage(account, toHex(ed25519.getPublicKey(receiveSecret))), accountSecret) : ''
  const wallet = new Wallet(store)
  if (!wallet.state.account) wallet.setProfile(name, account)
  const env: Environment = {
    deployment, wallet, now: () => clock.now, random: size => new Uint8Array(randomBytes(size)),
  }
  return {name, account, accountSecret, receiveSecret, receiveProof, deviceSecret, wallet, env, store}
}
type Phone = ReturnType<typeof phone>

function setup(change: Partial<ReserveListing> = {}) {
  const clock = {now: START}
  const payer = phone('Cjay', 1, clock)
  const ada = phone('Ada', 2, clock)
  const bolu = phone('Bolu', 3, clock)
  const reserve: ReserveListing = {
    id: '1', owner: payer.account, deviceKey: toHex(ed25519.getPublicKey(payer.deviceSecret)),
    deposited: units('100'), remaining: units('100'), expiresAt: START / 1000 + 3600,
    claimDeadline: START / 1000 + 90000, closed: false, overdrafts: 0, ...change,
  }
  payer.wallet.setReserve(reserve)
  for (const p of [payer, ada, bolu]) p.wallet.setListings([reserve], START)
  return {clock, payer, ada, bolu, reserve}
}

const template = buildTemplate([own, own, own], START)
const secrets = (payer: Phone) => ({template, deviceSecret: payer.deviceSecret.slice()})

function meet(payer: Phone, payee: Phone, amount: string, link = wire()) {
  const receiving = new PayeeSession(link.payee, payee.env, {
    name: payee.name, account: payee.account, receiveSecret: payee.receiveSecret, receiveProof: payee.receiveProof, amount,
  })
  const paying = new PayerSession(link.payer, payer.env)
  return {receiving, paying, link}
}
function approve(paying: PayerSession, receiving: PayeeSession, payer: Phone, amount: string, palms = template) {
  paying.select(amount, payer.deviceSecret)
  assert.equal(paying.state.step, 'accepted')
  assert.equal(receiving.state.step, 'joined')
  paying.approve(paymentId(receiving.request), {...secrets(payer), template: palms})
}
function pay(payer: Phone, payee: Phone, amount: string, link = wire()) {
  const session = meet(payer, payee, amount, link)
  approve(session.paying, session.receiving, payer, amount)
  assert.equal(session.paying.grab(own, false), true)
  session.receiving.release(own, false)
  return session
}

test('claim bytes match the contract fixture', () => {
  const vector = JSON.parse(readFileSync(new URL('./claim.vector.json', import.meta.url), 'utf8'))
  const claim = {
    reserveId: vector.reserveId, paymentId: vector.paymentId, to: vector.to,
    amount: vector.amount, expiresAt: Number(vector.expiresAt),
  }
  assert.equal(toHex(claimMessage(deployment, claim)), vector.message)
  assert.equal(signClaim(deployment, claim, new Uint8Array(32).fill(7)).signature, vector.signature)
})

test('a payment moves from reserve to a saved, verifiable claim', () => {
  const {payer, ada, reserve} = setup()
  const {paying, receiving} = pay(payer, ada, '15')
  assert.equal(paying.state.step, 'delivered')
  assert.equal(receiving.state.step, 'received')
  assert.equal(payer.wallet.available(START), parseAmount('85'))
  const [incoming] = ada.wallet.state.incoming
  assert.equal(incoming.status, 'pending')
  assert.equal(ada.wallet.pendingIn(), parseAmount('15'))
  assert.ok(verifyClaim(deployment, incoming.signed, reserve.deviceKey))
})

test('money set aside a moment ago is looked up during the payment', async () => {
  const {payer, ada, reserve} = setup()
  const newer = {...reserve, id: '2'}
  payer.wallet.setReserve(newer)
  ada.env.refresh = async () => ada.wallet.setListings([newer], START)
  const {paying, receiving} = meet(payer, ada, '15')
  paying.select('15', payer.deviceSecret)
  await new Promise(setImmediate)
  assert.equal(receiving.state.step, 'joined')
  assert.equal(paying.state.step, 'accepted')
})

test('money that Stellar does not list is still refused after looking again', async () => {
  const {payer, ada, reserve} = setup()
  payer.wallet.setReserve({...reserve, id: '2'})
  for (const refresh of [async () => ada.wallet.setListings([reserve], START), async () => { throw new Error('offline') }]) {
    ada.env.refresh = refresh
    const {paying, receiving} = meet(payer, ada, '15')
    paying.select('15', payer.deviceSecret)
    await new Promise(setImmediate)
    assert.equal(receiving.state.step, 'stopped')
    assert.equal(paying.state.step, 'stopped')
  }
})

test('two orders for the same merchant are separate payments', () => {
  const {payer, ada} = setup()
  pay(payer, ada, '15')
  pay(payer, ada, '15')
  assert.equal(ada.wallet.state.incoming.length, 2)
  assert.equal(payer.wallet.available(START), parseAmount('70'))
})

test('an honest phone cannot overspend across recipients, even after a restart', () => {
  const {clock, payer, ada, bolu} = setup()
  pay(payer, ada, '80')
  const restarted = phone('Cjay', 1, clock, payer.store)
  const {paying} = meet(restarted, bolu, '21')
  assert.throws(() => paying.select('21', restarted.deviceSecret), /Insufficient/)
  assert.equal(pay(restarted, bolu, '20').paying.state.step, 'delivered')
})

test('amounts must agree before anything else happens', () => {
  const {payer, ada} = setup()
  const {paying} = meet(payer, ada, '14')
  assert.throws(() => paying.select('15', payer.deviceSecret), /Amounts differ/)
  assert.equal(payer.wallet.state.outgoing.length, 0)
})

test('the wrong hand signs nothing and can be tried again', () => {
  const {payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  approve(paying, receiving, payer, '15')
  assert.equal(paying.grab(other, false), false)
  assert.equal(paying.state.step, 'approved')
  assert.ok(paying.grab(own, false))
  receiving.release(other, false)
  assert.equal(payer.wallet.state.outgoing.length, 0)
  assert.equal(receiving.state.step, 'hand')
  receiving.release(own, false)
  assert.equal(paying.state.step, 'delivered')
})

test('the hand that puts the money down has to be the one that picked it up', () => {
  const {payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  approve(paying, receiving, payer, '15', {...template, samples: [...own.cells, ...other.cells]})
  assert.ok(paying.grab(own, false))
  receiving.release(other, false)
  assert.equal(payer.wallet.state.outgoing.length, 0)
  receiving.release(own, false)
  assert.equal(paying.state.step, 'delivered')
})

test('a release before the fist, or without approval, does nothing', () => {
  const {payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  receiving.release(own, false)
  assert.throws(() => paying.grab(own, false), /Not ready/)
  paying.select('15', payer.deviceSecret)
  assert.throws(() => paying.approve('00', secrets(payer)), /changed/)
  assert.equal(payer.wallet.state.outgoing.length, 0)
})

test('approval lapses', () => {
  const {clock, payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  approve(paying, receiving, payer, '15')
  paying.grab(own, false)
  clock.now += 61_000
  receiving.release(own, false)
  assert.equal(paying.state.step, 'stopped')
  assert.equal(receiving.state.step, 'stopped')
  assert.equal(payer.wallet.state.outgoing.length, 0)
})

test('cancelling sends nothing', () => {
  const {payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  approve(paying, receiving, payer, '15')
  paying.grab(own, false)
  paying.cancel()
  assert.equal(receiving.state.step, 'stopped')
  assert.equal(payer.wallet.available(START), parseAmount('100'))
})

test('a lost receipt keeps the debit and reports delivery as unknown', () => {
  const {payer, ada} = setup()
  let armed = false
  const link = wire(from => {
    if (from === 'payee' && ada.wallet.state.incoming.length > 0) armed = true
    return !(from === 'payee' && armed)
  })
  const {paying} = pay(payer, ada, '15', link)
  assert.equal(paying.state.step, 'sending')
  link.drop()
  assert.equal(paying.state.step, 'unknown')
  assert.equal(payer.wallet.available(START), parseAmount('85'))
  assert.equal(payer.wallet.state.outgoing[0].delivery, 'unknown')
  assert.deepEqual(payer.wallet.state.outgoing[0].signed, ada.wallet.state.incoming[0].signed)
})

test('a crash between the debit and the signature releases the money', () => {
  const {clock, payer, ada} = setup()
  const {paying, receiving} = meet(payer, ada, '15')
  approve(paying, receiving, payer, '15')
  let crashed = ''
  const save = payer.store.set
  payer.store.set = (key, value) => {
    save(key, value)
    if (!crashed && JSON.parse(value).outgoing.length) crashed = value
  }
  paying.grab(own, false)
  receiving.release(own, false)
  const disk = memory()
  disk.set('wallet', crashed)
  assert.equal(JSON.parse(crashed).outgoing[0].signed, null)
  assert.equal(phone('Cjay', 1, clock, disk).wallet.available(START), parseAmount('100'))
})

test('recipients refuse reserves they cannot verify offline', () => {
  const cases: [Partial<ReserveListing>, RegExp][] = [
    [{id: '2'}, /offline since this money was set aside/],
    [{deviceKey: '00'.repeat(32)}, /does not control/],
    [{remaining: units('10')}, /too small/],
    [{closed: true}, /expired/],
    [{overdrafts: 1}, /overspent/],
  ]
  for (const [change, reason] of cases) {
    const {payer, ada, reserve} = setup()
    ada.wallet.setListings([{...reserve, ...change}], START)
    const {paying, receiving} = meet(payer, ada, '15')
    paying.select('15', payer.deviceSecret)
    assert.match((receiving.state as {reason: string}).reason, reason)
    assert.match((paying.state as {reason: string}).reason, reason)
  }
  const {clock, payer, ada} = setup()
  clock.now += 25 * 3600_000
  assert.throws(() => ada.wallet.checkPayer('1', payer.wallet.state.reserve!.deviceKey, '1', clock.now), /Go online/)
})

test('a recipient counts claims it already holds against the same reserve', () => {
  const {payer, ada, reserve} = setup()
  pay(payer, ada, '80')
  assert.throws(() => ada.wallet.checkPayer('1', reserve.deviceKey, '21', START), /too small/)
})

test('a copied phone can promise the same money twice, and both recipients see it as pending', () => {
  const {clock, payer, ada, bolu} = setup()
  const disk = memory()
  disk.set('wallet', payer.store.get('wallet')!)
  const clone = phone('Cjay', 1, clock, disk)
  pay(payer, ada, '80')
  pay(clone, bolu, '80')
  assert.equal(ada.wallet.state.incoming[0].status, 'pending')
  assert.equal(bolu.wallet.state.incoming[0].status, 'pending')
})

test('tampered, replayed and reordered messages do not open', () => {
  const [a, b] = [sessionKeys(new Uint8Array(randomBytes(32))), sessionKeys(new Uint8Array(randomBytes(32)))]
  const payer = new SecureChannel('payer', a, b.publicKey)
  const payee = new SecureChannel('payee', b, a.publicKey)
  const [first, second] = [payer.seal('one'), payer.seal('two')]
  assert.throws(() => payee.open(second))
  assert.equal(payee.open(first), 'one')
  assert.throws(() => payee.open(first))
  const bent = second.slice()
  bent[0] ^= 1
  assert.throws(() => payee.open(bent))
  assert.equal(payee.open(second), 'two')
})

test('someone in the middle cannot swap the session key', () => {
  const {payer, ada} = setup()
  const link = wire((from, bytes) => {
    if (from === 'payee' && bytes[0] === 2) bytes[1] ^= 1
    return true
  })
  const {paying} = meet(payer, ada, '15', link)
  assert.equal(paying.state.step, 'stopped')
})

test('packets rebuild long messages and reject oversized ones', () => {
  const message = new Uint8Array(randomBytes(3000))
  const reader = new PacketReader()
  const out = toPackets(message, 20).flatMap(packet => reader.push(packet))
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], message)
  assert.throws(() => new PacketReader().push(new Uint8Array([255, 255])), /range/)
})

test('latest ledger balance caps the reserve even after lost local state', () => {
  const {payer} = setup({remaining:units('9')})
  assert.equal(payer.wallet.available(START), parseAmount('9'))
})
test('a reserve list from the future cannot authorize a payment', () => {
  const {ada,reserve} = setup()
  assert.throws(() => ada.wallet.checkPayer('1', reserve.deviceKey, '15', START-1000), /Go online/)
})
test('a zero-sized radio packet is rejected before fragmentation', () => {
  assert.throws(() => toPackets(new Uint8Array([1]),0), /packet size/)
})

test('a phone key may ask for payments only with its wallet\'s signed word', () => {
  const {clock, payer} = setup()
  const listings = payer.wallet.state.listings
  const eve = {...phone('Eve', 4, clock, memory(), true)}
  eve.wallet.setListings(listings, START)
  assert.equal(pay(payer, eve, '15').paying.state.step, 'delivered')
  assert.equal(eve.wallet.state.incoming[0].signed.claim.to, eve.account)
  const forged = {...eve, receiveProof: phone('Mal', 5, clock, memory(), true).receiveProof}
  assert.equal(meet(payer, forged, '15').paying.state.step, 'stopped')
  assert.equal(meet(payer, {...eve, receiveProof: ''}, '15').paying.state.step, 'stopped')
})

test('the wallet message is signed the standard Stellar way', () => {
  // From the examples in SEP-53.
  const secret = StrKey.decodeEd25519SecretSeed('SAKICEVQLYWGSOJS4WW7HZJWAHZVEEBS527LHK5V4MLJALYKICQCJXMW')
  assert.equal(Buffer.from(signText('Hello, World!', secret), 'hex').toString('base64'),
    'fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==')
  assert.equal(mayReceive('GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L', '00'.repeat(32), 'zz'), false)
})
