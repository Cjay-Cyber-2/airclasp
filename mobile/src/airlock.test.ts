import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseAmount, preflight} from './airlock.ts'

const terms = {requestId:'one', recipient:'Ada', assetId:'USDC:issuer', amount:'15'}
const request = {...terms, amount:'15.00', expiresAtMs:2000}
const reserve = {assetId:terms.assetId, available:parseAmount('100'), validUntilMs:3000, committedRequests:new Set<string>()}

test('accept distinct purchases and reject retries', () => {
  const first = preflight(terms, request, reserve, 1000)
  const updated = {...reserve, available:first.remainingIfCommitted, committedRequests:new Set(['one'])}
  assert.throws(() => preflight(terms, request, updated, 1000), /Already/)
  const next = {...request, requestId:'two'}
  assert.equal(preflight(next, next, updated, 1000).remainingIfCommitted, parseAmount('70'))
})
test('shared balance covers any recipient only up to remaining funds', () => {
  const previous = {...request, amount:'80'}
  const first = preflight(previous, previous, reserve, 1000)
  const updated = {...reserve, available:first.remainingIfCommitted}
  const next = {...request, requestId:'two', recipient:'Bolu', amount:'21'}
  assert.throws(() => preflight(next, next, updated, 1000), /Insufficient/)
  const exact = {...next, amount:'20'}
  assert.equal(preflight(exact, exact, updated, 1000).remainingIfCommitted, 0n)
})
test('reject edited or expired terms', () => {
  for (const change of [{amount:'14'}, {amount:'16'}, {recipient:'Bolu'}, {assetId:'USDC:other'}, {requestId:'other'}, {expiresAtMs:1000}]) {
    assert.throws(() => preflight(terms, {...request,...change}, reserve, 1000))
  }
})
test('reject imprecise and invalid amounts', () => {
  for (const input of ['0','-1','1e3','0.00000001','999999999999','']) assert.throws(() => parseAmount(input))
  assert.equal(parseAmount('0.0000001'),1n)
})
