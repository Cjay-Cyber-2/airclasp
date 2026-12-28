import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Account, Keypair, Networks} from '@stellar/stellar-sdk'
import deployment from '../deployment.json' with {type:'json'}
import {fundingPlan} from './funding.ts'

const from = Keypair.random().publicKey(), to = Keypair.random().publicKey()
test('external funding binds source, destination, test network and maximum cost', () => {
  const plan = fundingPlan(deployment, from, to, '15')
  assert.equal(plan.sendMax, '1.50')
  const tx = plan.transaction(new Account(from, '42'))
  assert.equal(tx.networkPassphrase, Networks.TESTNET)
  assert.equal(tx.operations.length, 1)
  const op = tx.operations[0]
  assert.equal(op.type, 'pathPaymentStrictReceive')
  if (op.type === 'pathPaymentStrictReceive') {
    assert.equal(op.destination, to)
    assert.equal(op.destAsset.contractId(Networks.TESTNET), deployment.token)
    assert.equal(op.destAmount, '15.0000000')
  }
  assert.throws(() => plan.transaction(new Account(to, '0')))
})
test('funding rejects mainnet, another issuer, bad destination and arbitrary amounts', () => {
  for (const amount of ['0','1e2','4.1','1000','-1']) assert.throws(() => fundingPlan(deployment,from,to,amount))
  assert.throws(() => fundingPlan({...deployment,networkPassphrase:Networks.PUBLIC},from,to,'1'))
  assert.throws(() => fundingPlan({...deployment,asset:'USDC:'+from},from,to,'1'))
  assert.throws(() => fundingPlan(deployment,from,'Ada','1'))
})
