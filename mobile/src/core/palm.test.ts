import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTemplate, classifyPose, describePalm, encodePalm, extractPalm, facesPalm, matchesPalm, palmDistance, sharpness,
  MATCH_THRESHOLD, MIN_SHARPNESS, type GrayImage, type Point,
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
  const codes = views.map(view => view[0])
  for (let i = 0; i < codes.length; i++) {
    for (let j = 0; j < i; j++) {
      const distance = Math.min(...views[i].map(view => palmDistance(view, codes[j])))
      assert.ok(distance > MATCH_THRESHOLD, `${i} and ${j} gave ${distance}`)
    }
  }
})

test('templates need three agreeing scans of one hand', () => {
  const cells = [encodePalm(scan(1))]
  const capture = {hand: 'right' as const, cells}
  assert.throws(() => buildTemplate([capture], 0), /three times/)
  assert.throws(() => buildTemplate([capture, capture, {...capture, hand: 'left'}], 0), /same hand/)
  assert.throws(() => buildTemplate([capture, capture, {...capture, cells: [encodePalm(scan(2))]}], 0), /agree/)
  const template = buildTemplate([capture, capture, capture], 0)
  assert.ok(matchesPalm(template, capture))
  assert.ok(!matchesPalm(template, {...capture, hand: 'left'}))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: ['x'.repeat(1024)]}))
})

test('a palm turned while its finger joints stay put is still matched', () => {
  const drawn = drawPalm(1, SIZE, {angle: 0.14})
  const cells = describePalm(drawn, handPoints('open', SIZE))
  const plain = [cells[0]]
  const template = {hand: 'right' as const, samples: [encodePalm(scan(1))]}
  assert.ok(matchesPalm(template, {hand: 'right', cells}))
  assert.ok(palmDistance(template.samples[0], plain[0]) > Math.min(...cells.map(c => palmDistance(template.samples[0], c))))
  assert.ok(!matchesPalm(template, {hand: 'right', cells: Array(500).fill(cells[0])}))
})

test('blank and blurred views are too soft to use', () => {
  assert.ok(sharpness(new Uint8Array(128 * 128).fill(120)) < MIN_SHARPNESS)
  assert.ok(sharpness(scan(1)) > MIN_SHARPNESS)
})
