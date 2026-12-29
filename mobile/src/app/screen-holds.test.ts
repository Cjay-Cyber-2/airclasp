import {test} from 'node:test'
import assert from 'node:assert/strict'
import {screenHolds} from './screen-holds.ts'

test('the screen goes back to normal only when nobody needs it', () => {
  const calls: string[] = []
  const screen = screenHolds((awake, bright) => calls.push(`${awake}/${bright}`))
  const payment = screen.hold(false)
  const scan = screen.hold(true)
  scan()
  scan()
  payment()
  assert.deepEqual(calls, ['true/false', 'true/true', 'true/false', 'false/false'])
})
