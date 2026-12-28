import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildTemplate, matchesPalm} from '../core/palm.ts'
import {OWNER, STRANGER, palmsFrom} from './drawn-frames.ts'

test('the drawn hand passes every step and a drawn stranger does not', () => {
  const template = buildTemplate(palmsFrom('enroll', OWNER), 0)
  assert.ok(matchesPalm(template, palmsFrom('grab', OWNER)[0]))
  assert.ok(matchesPalm(template, palmsFrom('release', OWNER)[0]))
  assert.ok(!matchesPalm(template, palmsFrom('grab', STRANGER)[0]))
  assert.ok(!matchesPalm(template, palmsFrom('release', STRANGER)[0]))
})
