import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ChainError, ContractError} from './chain.ts'
import {sync, type SettlementChain} from './sync.ts'
import {Wallet, type Incoming, type ReserveListing} from '../core/wallet.ts'

const reserve: ReserveListing = {
  id: '1', owner: 'PAYER', deviceKey: 'aa', deposited: '100', remaining: '100',
  expiresAt: 2e9, claimDeadline: 2e9 + 1, closed: false, overdrafts: 0,
}
const payment = (paymentId: string): Omit<Incoming, 'status' | 'tx' | 'note'> => ({
  paymentId, name: 'Cjay', from: 'PAYER', amount: '80', createdAtMs: 1, simulatedHand: false,
  signed: {claim: {reserveId: '1', paymentId, to: 'ADA', amount: '80', expiresAt: 2e9}, signature: ''},
})
function phone(account: string) {
  const data = new Map<string, string>()
  const wallet = new Wallet({get: key => data.get(key) ?? null, set: (key, value) => void data.set(key, value)})
  wallet.setProfile(account, account)
  return wallet
}
/** Behaves like the contract for the calls sync makes. */
function ledger() {
  let remaining = 100n
  const paid = new Set<string>()
  const reported = new Set<string>()
  const chain: SettlementChain = {
    listReserves: async () => [{...reserve, remaining: String(remaining), overdrafts: reported.size}],
    balance: async () => '7',
    isPaid: async (_, id) => paid.has(id),
    redeem: async (_, {claim}) => {
      if (paid.has(claim.paymentId)) throw new ChainError('', ContractError.AlreadyPaid)
      if (BigInt(claim.amount) > remaining) throw new ChainError('', ContractError.InsufficientReserve)
      remaining -= BigInt(claim.amount)
      paid.add(claim.paymentId)
      return {value: remaining, tx: 'tx-' + claim.paymentId}
    },
    reportOverdraft: async (_, {claim}) => {
      reported.add(claim.paymentId)
      return {value: 1, tx: 'report-' + claim.paymentId}
    },
  }
  return {chain, paid, reported}
}
const secret = new Uint8Array(32)

test('claims settle, and running it twice changes nothing', async () => {
  const {chain} = ledger()
  const ada = phone('ADA')
  ada.addIncoming(payment('p1'))
  await sync(chain, ada, secret, null, () => 5)
  assert.deepEqual([ada.state.incoming[0].status, ada.state.incoming[0].tx], ['settled', 'tx-p1'])
  await sync(chain, ada, secret, null, () => 6)
  assert.equal(ada.state.incoming[0].tx, 'tx-p1')
  assert.equal(ada.state.walletBalance, '7')
  assert.equal(ada.state.syncedAtMs, 6)
})

test('of two claims on the same money, the later one fails and is reported', async () => {
  const {chain, reported} = ledger()
  const [ada, bolu] = [phone('ADA'), phone('BOLU')]
  ada.addIncoming(payment('p1'))
  bolu.addIncoming(payment('p2'))
  await sync(chain, ada, secret, null, () => 5)
  await sync(chain, bolu, secret, null, () => 5)
  assert.equal(bolu.state.incoming[0].status, 'overdrawn')
  assert.ok(reported.has('p2'))
  assert.equal(bolu.pendingIn(), 0n)
  assert.equal(bolu.state.listings[0].overdrafts, 1)
})

test('a network failure leaves the claim pending for next time', async () => {
  const {chain} = ledger()
  const ada = phone('ADA')
  ada.addIncoming(payment('p1'))
  await assert.rejects(sync({...chain, redeem: async () => { throw new Error('offline') }}, ada, secret, null, () => 5))
  assert.equal(ada.state.incoming[0].status, 'pending')
  await sync(chain, ada, secret, null, () => 6)
  assert.equal(ada.state.incoming[0].status, 'settled')
})

test('a reserve opened just before a crash is found again', async () => {
  const {chain} = ledger()
  const payer = phone('PAYER')
  await sync(chain, payer, secret, 'aa', () => 5)
  assert.equal(payer.state.reserve?.id, '1')
})

function outgoing() {
  const payer = phone('PAYER')
  payer.setReserve(reserve)
  const request = {
    requestId:'shop1', name:'Ada', amount:'0.000008', to:'ADA', asset:'TEST', contract:'reserve',
    sessionKey:'session', networkPassphrase:'testnet', expiresAtMs:1000,
  }
  const receipt = payer.commit(request, request.amount, 1, claim => ({claim, signature:'fixture'}))
  return {payer, receipt}
}

test('sender alone settles acknowledged claims once, but never initiates a payment on lost acknowledgment', async () => {
  const {payer, receipt} = outgoing()
  const {chain, paid} = ledger()
  await sync(chain, payer, secret, null, () => 10)
  assert.equal(paid.size, 0)
  payer.markDelivered(receipt.paymentId)
  await sync(chain, payer, secret, null, () => 11)
  assert.equal(payer.state.outgoing[0].settledTx, 'tx-' + receipt.paymentId)
  assert.equal(payer.available(11), 20n)
  await sync(chain, payer, secret, null, () => 12)
  assert.equal(paid.size, 1)
})

test('a network interruption leaves sender retryable using the same signature', async () => {
  const {payer, receipt} = outgoing()
  const {chain} = ledger()
  payer.markDelivered(receipt.paymentId)
  await assert.rejects(sync({...chain, redeem: async () => { throw Error('offline') }}, payer, secret, null, () => 10))
  assert.equal(payer.state.outgoing[0].settled, false)
  assert.deepEqual(payer.state.outgoing[0].signed, receipt.signed)
  await sync(chain, payer, secret, null, () => 11)
  assert.equal(payer.state.outgoing[0].settled, true)
})

test('a concurrent redemption wins without a false failure on the recipient', async () => {
  const {chain, paid} = ledger()
  const ada = phone('ADA')
  ada.addIncoming(payment('simultaneous'))
  await sync({...chain, redeem: async () => {
    paid.add('simultaneous')
    throw Error('submitted from the other device first')
  }}, ada, secret, null, () => 10)
  assert.equal(ada.state.incoming[0].status, 'settled')
})
