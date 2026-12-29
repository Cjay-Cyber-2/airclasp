import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTemplate, classifyPose, describePalm, encodePalm, extractPalm, facesPalm, matchesPalm, palmDistance, sharpness,
  MATCH_THRESHOLD, SURE_THRESHOLD, MIN_SHARPNESS, type GrayImage, type Point,
} from './palm.ts'
import {drawPalm, handPoints} from './synthetic-hand.ts'

const SIZE = {width: 480, height: 640}
const scan = (person: number, view: Parameters<typeof drawPalm>[2] = {}) => {
  const image: GrayImage = drawPalm(person, SIZE, view)
  return extractPalm(image, handPoints('open', SIZE, view))
}

test('poses are read from finger positions at any angle', () => {
  for (const angle of [-0.6, 0, 0.6, 2]) {
    assert.equal(classifyPose(handPoints('open', SIZE, {angle})), 'open')
    assert.equal(classifyPose(handPoints('fist', SIZE, {angle})), 'fist')
  }
  assert.equal(classifyPose([] as Point[]), 'other')
})

test('the back of a hand is not a palm', () => {
  const points = handPoints('open', SIZE)
  assert.notEqual(facesPalm(points, 'right'), facesPalm(points, 'left'))
})

test('the same drawn palm matches when moved, turned, resized and relit', () => {
  const first = encodePalm(scan(1))
  for (const view of [{angle: 0.15}, {scale: 0.85}, {shiftX: 30, shiftY: -20}, {light: 0.6, noise: 6, seed: 5}]) {
    const distance = palmDistance(first, encodePalm(scan(1, view)))
    assert.ok(distance < MATCH_THRESHOLD, `${JSON.stringify(view)} gave ${distance}`)
  }
})

test('different drawn palms do not match', () => {
  const views = Array.from({length: 12}, (_, person) => describePalm(drawPalm(person + 1, SIZE), handPoints('open', SIZE)))
  for (let i = 0; i < views.length; i++) {
    for (let j = 0; j < i; j++) {
      const distance = palmDistance(views[i], views[j])
      assert.ok(distance > MATCH_THRESHOLD, `${i} and ${j} gave ${distance}`)
    }
  }
})

test('templates need three agreeing scans of one hand', () => {
  const cells = [encodePalm(scan(1))]
  const capture = {hand: 'right' as const, cells}
  assert.throws(() => buildTemplate([capture], 0), /three times/)
  assert.throws(() => buildTemplate([capture, capture, {...capture, cells: [encodePalm(scan(2))]}], 0), /agree/)
  const template = buildTemplate([capture, capture, capture], 0)
  assert.ok(matchesPalm(template, capture))
  // The model often calls a right hand a left one in poor light, so the label decides nothing.
  assert.ok(matchesPalm(template, {...capture, hand: 'left'}))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: ['x'.repeat(1024)]}))
})

test('a look that is only fairly close needs a second look to agree', () => {
  const first = encodePalm(scan(1))
  /** The same palm with some of its lines smeared, until it is only fairly close. */
  const smeared = (step: number) => {
    const cells = [...first]
    for (let at = 0; ; at = (at + step) % cells.length) {
      cells[at] = ((parseInt(cells[at], 12) + 3) % 12).toString(12)
      const look = cells.join('')
      if (palmDistance(first, look) > SURE_THRESHOLD) return look
    }
  }
  const looks = [smeared(37), smeared(101)]
  for (const look of looks) assert.ok(palmDistance(first, look) <= MATCH_THRESHOLD)
  const template = {samples: [first]}
  assert.ok(!matchesPalm(template, {hand: 'right', cells: [looks[0]]}))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: [looks[0], looks[0]]}), 'the same look twice is one look')
  assert.ok(matchesPalm(template, {hand: 'right', cells: looks}))
})

test('a palm turned while its finger joints stay put is still matched, and one good look is enough', () => {
  const turned = describePalm(drawPalm(1, SIZE, {angle: 0.14}), handPoints('open', SIZE))
  const stranger = encodePalm(scan(2))
  const template = {samples: [encodePalm(scan(1))]}
  assert.ok(matchesPalm(template, {hand: 'right', cells: [stranger, turned]}))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: [stranger]}))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: Array(500).fill(turned)}), 'a flood of guesses is refused')
})

test('torch light in a dark room does not change the lines', () => {
  const lit = scan(1)
  const torch = lit.map((tone, i) => {
    const [x, y] = [i % 128 / 128 - 0.3, Math.floor(i / 128) / 128 - 0.6]
    return Math.min(255, tone * (0.25 + 1.3 * Math.exp(-(x * x + y * y) / 0.2)))
  })
  assert.ok(palmDistance(encodePalm(lit), encodePalm(torch)) < MATCH_THRESHOLD)
})

test('blank and blurred views are too soft to use', () => {
  assert.ok(sharpness(new Uint8Array(128 * 128).fill(120)) < MIN_SHARPNESS)
  assert.ok(sharpness(scan(1)) > MIN_SHARPNESS)
})
