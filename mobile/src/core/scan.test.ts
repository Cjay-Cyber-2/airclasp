import {test} from 'node:test'
import assert from 'node:assert/strict'
import {matchesPalm, type Hand, type Point} from './palm.ts'
import {ScanMachine, type Frame, type ScanMode} from './scan.ts'
import {drawPalm, handPoints} from './synthetic-hand.ts'

const size = {width: 480, height: 640}
const image = drawPalm(1, size)
const frame = (atMs: number, pose: 'open' | 'fist' | null, change: Partial<Frame> & {side?: Hand; points?: Point[]} = {}): Frame => ({
  atMs, ...size, pixels: () => image,
  hand: pose && {side: change.side ?? 'right', points: change.points ?? handPoints(pose, size)}, ...change,
})
/** Runs one pose per frame at 30 fps: o open, f fist, . no hand. */
function play(mode: ScanMode, poses: string) {
  const machine = new ScanMachine(mode)
  let last = machine.next(frame(1, null))
  ;[...poses].forEach((pose, i) => {
    last = machine.next(frame(1 + (i + 1) * 33, pose === 'o' ? 'open' : pose === 'f' ? 'fist' : null))
  })
  return last
}

test('grab needs a palm and then a fist', () => {
  assert.equal(play('grab', 'oooooo').hint, 'close-hand')
  assert.equal(play('grab', 'oooooo').palms, null)
  assert.equal(play('grab', 'ffffff').palms, null)
  assert.equal(play('grab', 'oooooofff').palms?.length, 1)
})

test('release needs a fist and then a palm', () => {
  assert.equal(play('release', 'ooooooooo').hint, 'show-fist')
  assert.equal(play('release', 'fff').hint, 'open-hand')
  assert.equal(play('release', 'fffoooooo').palms?.length, 1)
})

test('losing the hand mid-gesture starts it again', () => {
  const gone = '.'.repeat(30)
  assert.equal(play('grab', `oooooo${gone}fff`).palms, null)
  assert.equal(play('release', `fff${gone}oooooo`).palms, null)
  assert.equal(play('grab', 'oooooo...fff').palms?.length, 1)
})

test('enrollment takes three spaced looks that agree', () => {
  assert.equal(play('enroll', 'o'.repeat(20)).captured, 1)
  const {palms} = play('enroll', 'o'.repeat(70))
  assert.equal(palms?.length, 3)
  assert.ok(matchesPalm({hand: 'right', samples: [palms![0].cells[0]]}, palms![2]))
})

test('unusable views explain themselves', () => {
  const hint = (change: Parameters<typeof frame>[2]) => {
    const machine = new ScanMachine('grab')
    let last = machine.next(frame(1, 'open', change))
    for (let i = 2; i < 8; i++) last = machine.next(frame(i * 33, 'open', change))
    return last.hint
  }
  assert.equal(hint({side: 'left'}), 'turn-over')
  assert.equal(hint({points: handPoints('open', size, {scale: 0.4})}), 'closer')
  assert.equal(hint({points: handPoints('open', size, {shiftX: 200})}), 'inside')
  const flat = (tone: number) => () => ({...size, data: new Uint8Array(size.width * size.height).fill(tone)})
  assert.equal(hint({pixels: flat(10)}), 'light')
  assert.equal(hint({pixels: flat(130)}), 'blurry')
})

test('multiple hands, a hand switch or a paused camera disarms the release', () => {
  for (const gap of [frame(100, null, {multiple: true}), frame(100, 'open', {side:'left'}), frame(1500,'open')]) {
    const machine = new ScanMachine('release')
    for (const at of [1, 33, 66]) machine.next(frame(at, 'fist'))
    const reset = machine.next(gap)
    assert.equal(reset.hint, gap.multiple ? 'one-hand' : 'show-fist')
    for (let i=1; i<=8; i++) assert.equal(machine.next(frame(gap.atMs+i*33,'open')).palms,null)
  }
})
