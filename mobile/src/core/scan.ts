import {
  classifyPose, describePalm, extractPalm, facesPalm, matchesPalm, palmWidth, sharpness,
  MIN_PALM_PIXELS, MIN_SHARPNESS, type GrayImage, type Hand, type PalmCode, type Point,
} from './palm.ts'

/** enroll: three looks at one palm. grab: open palm, then fist. release: fist, then open palm. */
export type ScanMode = 'enroll' | 'grab' | 'release'

export type Hint =
  | 'one-hand' | 'show-palm' | 'hold' | 'closer' | 'inside' | 'turn-over' | 'light' | 'blurry'
  | 'move-a-little' | 'close-hand' | 'show-fist' | 'open-hand'

export type Frame = {
  atMs: number
  multiple?: boolean
  hand: {side: Hand; points: Point[]} | null
  width: number
  height: number
  /** Read only when a palm looks usable, because copying pixels is slow. */
  pixels(): GrayImage
}

export type ScanStep = {hint: Hint; captured: number; palms: PalmCode[] | null}

const STEADY_FRAMES = 3
const FIST_FRAMES = 3
const ENROLL_LOOKS = 3
const ENROLL_GAP_MS = 700
/** A closed or opened hand must follow quickly, and tracking must not be lost for long. */
const GESTURE_WINDOW_MS = 12_000
const LOST_MS = 700

/** Turns a stream of camera frames into a finished gesture. Holds no pictures. */
export class ScanMachine {
  readonly mode: ScanMode
  #palms: PalmCode[] = []
  #steady = 0
  #fists = 0
  #lastPoints: Point[] | null = null
  #side: Hand | null = null
  #lastSeenMs = 0
  #lastPalmMs = -Infinity
  #armedMs = 0
  #finished = false

  constructor(mode: ScanMode) { this.mode = mode }

  next(frame: Frame): ScanStep {
    const {hand, atMs} = frame
    if (this.#finished) return this.#step('hold')
    if (frame.multiple) {
      this.#restart()
      return this.#step('one-hand')
    }
    if (this.#lastSeenMs && atMs - this.#lastSeenMs > LOST_MS) this.#restart()
    if (!hand || (this.#side && hand.side !== this.#side)) {
      this.#steady = 0
      if (hand && hand.side !== this.#side) this.#restart()
      return this.#step(this.#prompt())
    }
    this.#lastSeenMs = atMs
    const pose = classifyPose(hand.points)
    if (this.mode === 'grab' && this.#palms.length) return this.#awaitFist(pose === 'fist', atMs)
    if (this.mode === 'release' && this.#fists < FIST_FRAMES) return this.#awaitFirstFist(pose === 'fist', hand.side, atMs)
    if (this.mode === 'release' && atMs - this.#armedMs > GESTURE_WINDOW_MS) {
      this.#restart()
      return this.#step(this.#prompt())
    }
    if (pose !== 'open') {
      this.#steady = 0
      return this.#step(this.#prompt())
    }
    return this.#readPalm(frame, hand)
  }

  #step(hint: Hint): ScanStep {
    return {hint, captured: this.#palms.length, palms: this.#finished ? this.#palms : null}
  }

  #prompt(): Hint {
    if (this.mode === 'release') return this.#fists < FIST_FRAMES ? 'show-fist' : 'open-hand'
    if (this.mode === 'grab' && this.#palms.length) return 'close-hand'
    return 'show-palm'
  }

  #restart() {
    // Enrollment may pause between looks. A payment gesture may not.
    if (this.mode !== 'enroll') this.#palms = []
    if (!this.#palms.length) this.#side = null
    this.#fists = 0
    this.#steady = 0
    this.#lastPoints = null
    this.#lastSeenMs = 0
  }

  #awaitFist(fist: boolean, atMs: number): ScanStep {
    if (atMs - this.#armedMs > GESTURE_WINDOW_MS) {
      this.#restart()
      return this.#step(this.#prompt())
    }
    this.#fists = fist ? this.#fists + 1 : 0
    if (this.#fists >= FIST_FRAMES) this.#finished = true
    return this.#step('close-hand')
  }

  #awaitFirstFist(fist: boolean, side: Hand, atMs: number): ScanStep {
    this.#fists = fist ? this.#fists + 1 : 0
    if (this.#fists >= FIST_FRAMES) {
      this.#side = side
      this.#armedMs = atMs
      this.#lastPoints = null
    }
    return this.#step(this.#prompt())
  }

  #readPalm(frame: Frame, {side, points}: NonNullable<Frame['hand']>): ScanStep {
    const again = this.mode === 'enroll' && frame.atMs - this.#lastPalmMs < ENROLL_GAP_MS
    if (again) return this.#step('move-a-little')
    const problem = framing(points, side, frame)
    const moved = this.#lastPoints
      ? Math.max(...[0, 5, 9, 17].map(i => Math.hypot(points[i].x - this.#lastPoints![i].x, points[i].y - this.#lastPoints![i].y)))
      : Infinity
    this.#lastPoints = points
    if (problem) {
      this.#steady = 0
      return this.#step(problem)
    }
    this.#steady = moved < palmWidth(points) * 0.08 ? this.#steady + 1 : 0
    if (this.#steady < STEADY_FRAMES) return this.#step('hold')
    const image = frame.pixels()
    const palm = extractPalm(image, points)
    const light = average(palm)
    if (light < 45 || light > 235) return this.#step('light')
    if (sharpness(palm) < MIN_SHARPNESS) return this.#step('blurry')
    this.#accept({hand: side, cells: describePalm(image, points)}, frame.atMs)
    return this.#step(this.#finished ? 'hold' : this.mode === 'grab' ? 'close-hand' : 'move-a-little')
  }

  #accept(palm: PalmCode, atMs: number) {
    this.#side = palm.hand
    this.#steady = 0
    this.#lastPalmMs = atMs
    this.#armedMs = atMs
    if (this.mode === 'enroll' && this.#palms.length &&
        !matchesPalm({hand: palm.hand, samples: this.#palms.map(p => p.cells[0])}, palm)) {
      // A bad look somewhere. Begin again rather than guess which one it was.
      this.#palms = []
    }
    this.#palms.push(palm)
    this.#finished = this.mode === 'release' || (this.mode === 'enroll' && this.#palms.length === ENROLL_LOOKS)
  }
}

function framing(points: Point[], side: Hand, {width, height}: Frame): Hint | null {
  if (!facesPalm(points, side)) return 'turn-over'
  if (points.some(p => p.x < 0 || p.y < 0 || p.x > width || p.y > height)) return 'inside'
  // A palm tilted away from the camera looks too narrow for its length.
  const length = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y)
  if (palmWidth(points) < length * 0.5) return 'show-palm'
  return palmWidth(points) < MIN_PALM_PIXELS ? 'closer' : null
}

const average = (pixels: Uint8Array) => pixels.reduce((total, value) => total + value, 0) / pixels.length
