import {ScanMachine, type Frame, type ScanMode, type ScanStep} from '../core/scan.ts'
import type {GrayImage, PalmCode} from '../core/palm.ts'
import {drawPalm, handPoints, type View} from '../core/synthetic-hand.ts'

export const SIZE = {width: 480, height: 640}
export const OWNER = 1
export const STRANGER = 2
export const FRAME_MS = 50

const LOOKS: Record<ScanMode, View[]> = {
  enroll: [{seed: 1}, {seed: 2, angle: 0.06, shiftX: 12}, {seed: 3, angle: -0.05, scale: 1.05}],
  grab: [{seed: 4, angle: 0.03, shiftX: -10}],
  release: [{seed: 5, angle: -0.04, scale: 0.97, shiftY: 10}],
}
const drawn = new Map<string, GrayImage>()
function picture(person: number, view: View): GrayImage {
  const key = `${person}/${view.seed}`
  if (!drawn.has(key)) drawn.set(key, drawPalm(person, SIZE, view))
  return drawn.get(key)!
}

export type DrawnFrame = Frame & {pose: 'open' | 'fist'; image: GrayImage}

/** What a drawn hand does in front of the camera: hold open, close, or open again. */
export function drawnFrame(mode: ScanMode, person: number, index: number): DrawnFrame {
  const looks = LOOKS[mode]
  const view = looks[Math.min(Math.floor(index / 18), looks.length - 1)]
  const pose = mode === 'grab' && index >= 16 || mode === 'release' && index < 14 ? 'fist' : 'open'
  const image = picture(person, view)
  return {
    atMs: 1 + index * FRAME_MS, ...SIZE, pose, image, pixels: () => image,
    hand: {side: 'right', points: handPoints(pose, SIZE, view)},
  }
}

export const newScan = (mode: ScanMode) => {
  const machine = new ScanMachine(mode)
  return (frame: DrawnFrame): ScanStep => machine.next(frame)
}

/** The whole gesture at once, through the same scanner rules as a camera. */
export function palmsFrom(mode: ScanMode, person: number): PalmCode[] {
  const scan = newScan(mode)
  for (let index = 0; index < 200; index++) {
    const {palms} = scan(drawnFrame(mode, person, index))
    if (palms) return palms
  }
  throw new Error('The drawn hand could not be read')
}
