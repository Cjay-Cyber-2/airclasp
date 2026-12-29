import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LightMeter, type SmallFrame} from './light.ts'
import {handPoints} from './synthetic-hand.ts'

const size = {width: 48, height: 64}
const points = handPoints('open', size)
/** A room of one brightness, with the hand's part of the picture in another. */
function picture(room: number, palm = room): SmallFrame {
  const data = new Uint8Array(size.width * size.height).fill(room)
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(size.height, Math.max(...ys)); y++)
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(size.width, Math.max(...xs)); x++) data[y * size.width + x] = palm
  return {...size, data}
}
const run = (meter: LightMeter, fromMs: number, toMs: number, room: number, palm?: number) => {
  let last = meter.next(fromMs, picture(room, palm), palm === undefined ? null : points)
  for (let at = fromMs + 100; at <= toMs; at += 100) last = meter.next(at, picture(room, palm), palm === undefined ? null : points)
  return last
}

test('a dark room turns the light on before any hand is found', () => {
  assert.equal(run(new LightMeter(), 0, 1000, 12).lamp, true)
})

test('the light stays on for the rest of the scan', () => {
  const meter = new LightMeter()
  run(meter, 0, 1000, 12)
  assert.equal(run(meter, 1100, 6000, 150, 160).lamp, true)
  assert.equal(run(meter, 6100, 9000, 150).lamp, true)
})

test('ordinary light changes nothing', () => {
  for (const tone of [70, 110, 150, 190]) assert.deepEqual(run(new LightMeter(), 0, 5000, tone, tone), {lamp: false, exposure: 0})
})

test('black pictures while the camera opens, or one passing shadow, are not a dark room', () => {
  const meter = new LightMeter()
  run(meter, 0, 400, 0)
  assert.equal(run(meter, 500, 2000, 120).lamp, false)
  run(meter, 2100, 2300, 5)
  assert.equal(run(meter, 2400, 4000, 120).lamp, false)
})

test('a washed-out palm makes the camera darker, in steps and within a limit', () => {
  const meter = new LightMeter()
  assert.equal(run(meter, 0, 600, 120, 245).exposure, -0.5)
  assert.equal(run(meter, 700, 8000, 120, 245).exposure, -2)
  // Once the palm is readable the camera is left as it is, so the picture does not swing.
  assert.equal(run(meter, 8100, 12000, 80, 150).exposure, -2)
  // The next hand starts fresh.
  assert.equal(run(meter, 12100, 16000, 120).exposure, 0)
  assert.equal(run(meter, 16100, 17000, 120, 150).lamp, false)
})

test('a hand in front of a bright window gets the light and a brighter picture', () => {
  const {lamp, exposure} = run(new LightMeter(), 0, 3000, 200, 25)
  assert.equal(lamp, true)
  assert.ok(exposure > 0)
})
