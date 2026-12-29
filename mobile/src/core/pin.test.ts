import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PinGuard, sealPin} from './pin.ts'

const guard = () => {
  const data = new Map<string, string>()
  const store = {get: (key: string) => data.get(key) ?? null, set: (key: string, value: string) => void data.set(key, value)}
  return {store, pin: new PinGuard(store)}
}
const sealed = sealPin('2580', new Uint8Array(16).fill(7))

test('only the right PIN passes, and the PIN itself is not saved', () => {
  const {pin} = guard()
  pin.check(sealed, '2580', 0)
  assert.throws(() => pin.check(sealed, '2581', 0), /Wrong PIN/)
  assert.ok(!sealed.includes('2580'))
  assert.throws(() => sealPin('25a0', new Uint8Array(16)), /4 numbers/)
})

test('guessing gets slower, even after a restart, and the right PIN clears it', () => {
  const {pin, store} = guard()
  for (let i = 0; i < 3; i++) assert.throws(() => pin.check(sealed, '0000', 0), /Try again$/)
  assert.throws(() => pin.check(sealed, '0000', 0), /30 seconds/)
  const restarted = new PinGuard(store)
  assert.throws(() => restarted.check(sealed, '2580', 29_000), /Too many/)
  assert.throws(() => restarted.check(sealed, '0000', 31_000), /60 seconds/)
  restarted.check(sealed, '2580', 100_000)
  assert.throws(() => restarted.check(sealed, '0000', 100_000), /Try again$/)
})
