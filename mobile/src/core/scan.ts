import {
  classifyPose, encodePalm, extractPalm, facesPalm, matchesPalm, palmWidth, sharpness,
  MAX_LOOKS, MIN_PALM_PIXELS, MIN_SHARPNESS, type GrayImage, type Hand, type PalmCode, type Point,
} from './palm.ts'

/** enroll: three spaced looks at one palm. grab: open palm, then fist. release: fist, then open palm. */
export type ScanMode = 'enroll' | 'grab' | 'release'

export type Hint =
  | 'show-palm' | 'hold' | 'closer' | 'inside' | 'turn-over' | 'dark' | 'bright' | 'blurry'
  | 'move-a-little' | 'close-hand' | 'show-fist' | 'open-hand'

export type Frame = {
  atMs: number
  hand: {side: Hand; points: Point[]} | null
  width: number
  height: number
  /** Read only when a palm looks usable, because copying pixels is slow. */
  pixels(): GrayImage
}

export type ScanStep = {hint: Hint; captured: number; palms: PalmCode[] | null}

const STEADY_FRAMES = 2
const FIST_FRAMES = 2
const ENROLL_LOOKS = 3
const ENROLL_GAP_MS = 700
/** A closed or opened hand must follow within this time. */
const GESTURE_WINDOW_MS = 15_000
/** Tracking often drops for a moment while fingers fold or unfold. */
const LOST_MS = 2_500
/** Payment gestures read several frames, because one of them is often smeared or badly lit. */
const LOOK_GAP_MS = 90
const LOOKS_WITHIN_MS = 1_200
/** After this long, a poor camera's best is accepted and the match decides. */
const PATIENCE_MS = 1_500
const GOOD_SHARPNESS = 12
const SIDE_MEMORY = 6

/** Turns a stream of camera frames into a finished gesture. Holds no pictures. */
export class ScanMachine {
  readonly mode: ScanMode
  #looks: PalmCode[] = []
  #steady = 0
  #fists = 0
  #lastPoints: Point[] | null = null
  /** Above zero is a right hand. Single frames mislabel hands in poor light, so they only vote. */
  #side = 0
  #lastSeenMs = 0
  #firstLookMs = 0
  #lastLookMs = -Infinity
  #armedMs = 0
  #openSinceMs = 0
  #finished = false

  constructor(mode: ScanMode) { this.mode = mode }

  next(frame: Frame): ScanStep {
    const {hand, atMs} = frame
    if (this.#finished) return this.#step('hold')
    const waited = this.#armedMs && atMs - this.#armedMs > GESTURE_WINDOW_MS
    if (waited || (this.#lastSeenMs && atMs - this.#lastSeenMs > LOST_MS)) this.#restart()
    if (!hand) return this.#pause(this.#prompt())
    this.#lastSeenMs = atMs
    const pose = classifyPose(hand.points)
    if (this.mode === 'grab' && this.#armedMs && pose !== 'open') return this.#fold(pose === 'fist')
    if (this.mode === 'release' && !this.#armedMs) return this.#awaitFirstFist(pose, atMs)
    if (pose !== 'open') {
      // The hand closed again part way through. What was read so far is enough to try.
      if (this.mode === 'release' && this.#looks.length) this.#finished = true
      return this.#pause(this.#prompt())
    }
    this.#fists = 0
    this.#side = Math.max(-SIDE_MEMORY, Math.min(SIDE_MEMORY, this.#side + (hand.side === 'right' ? 1 : -1)))
    return this.#readPalm(frame, hand.points)
  }

  #step(hint: Hint): ScanStep {
    return {hint, captured: this.#looks.length, palms: this.#finished ? this.#palms() : null}
  }

  /** Enrollment hands over each look. A payment gesture is one capture made of several looks. */
  #palms(): PalmCode[] {
    if (this.mode === 'enroll') return this.#looks
    return [{hand: this.#looks[0].hand, cells: this.#looks.map(look => look.cells[0])}]
  }

  #pause(hint: Hint): ScanStep {
    this.#steady = 0
    this.#lastPoints = null
    this.#openSinceMs = 0
    return this.#step(hint)
  }

  #prompt(): Hint {
    if (this.mode === 'release') return this.#armedMs ? 'open-hand' : 'show-fist'
    return this.mode === 'grab' && this.#armedMs ? 'close-hand' : 'show-palm'
  }

  #restart() {
    // Enrollment may pause between looks. A payment gesture may not.
    if (this.mode !== 'enroll') this.#looks = []
    this.#side = 0
    this.#fists = 0
    this.#armedMs = 0
    this.#lastSeenMs = 0
    this.#pause('hold')
  }

  #fold(fist: boolean): ScanStep {
    if (fist && ++this.#fists >= FIST_FRAMES) this.#finished = true
    return this.#step('close-hand')
  }

  #awaitFirstFist(pose: 'open' | 'fist' | 'other', atMs: number): ScanStep {
    if (pose === 'open') this.#fists = 0
    else if (pose === 'fist' && ++this.#fists >= FIST_FRAMES) this.#armedMs = atMs
    // The model finds an open hand more easily than a fist, and then follows it as it closes.
    return this.#step(this.#armedMs ? 'open-hand' : pose === 'open' ? 'close-hand' : 'show-fist')
  }

  #readPalm(frame: Frame, points: Point[]): ScanStep {
    const {atMs} = frame
    const reading = this.mode !== 'enroll' && this.#looks.length > 0
    if (reading && this.#looks.length === MAX_LOOKS) return this.#step(this.#prompt())
    if (reading && atMs - this.#firstLookMs > LOOKS_WITHIN_MS) return this.#enough()
    if (atMs - this.#lastLookMs < (this.mode === 'enroll' ? ENROLL_GAP_MS : LOOK_GAP_MS)) {
      return this.#step(this.mode === 'enroll' ? 'move-a-little' : 'hold')
    }
    const problem = framing(points, this.#side < 0 ? 'left' : 'right', frame)
    const moved = this.#lastPoints
      ? Math.max(...[0, 5, 9, 17].map(i => Math.hypot(points[i].x - this.#lastPoints![i].x, points[i].y - this.#lastPoints![i].y)))
      : Infinity
    this.#lastPoints = points
    if (problem) {
      this.#steady = 0
      return this.#step(problem)
    }
    this.#openSinceMs ||= atMs
    const patient = atMs - this.#openSinceMs < PATIENCE_MS
    this.#steady = moved < palmWidth(points) * 0.12 ? this.#steady + 1 : 0
    if (patient && this.#steady < STEADY_FRAMES) return this.#step('hold')
    const palm = extractPalm(frame.pixels(), points)
    const light = palm.reduce((total, value) => total + value, 0) / palm.length
    if (light < (patient ? 35 : 14)) return this.#step('dark')
    if (light > (patient ? 238 : 248)) return this.#step('bright')
    if (sharpness(palm) < (patient ? GOOD_SHARPNESS : MIN_SHARPNESS)) return this.#step('blurry')
    return this.#accept({hand: this.#side < 0 ? 'left' : 'right', cells: [encodePalm(palm)]}, atMs)
  }

  #accept(look: PalmCode, atMs: number): ScanStep {
    this.#lastLookMs = atMs
    if (this.mode === 'enroll') {
      this.#steady = 0
      this.#openSinceMs = 0
      // A bad look somewhere. Begin again rather than guess which one it was.
      if (this.#looks.length && !this.#looks.some(earlier => matchesPalm({samples: earlier.cells}, look))) this.#looks = []
      this.#looks.push(look)
      this.#finished = this.#looks.length === ENROLL_LOOKS
      return this.#step(this.#finished ? 'hold' : 'move-a-little')
    }
    if (!this.#looks.length) this.#firstLookMs = atMs
    this.#looks.push(look)
    if (this.mode === 'grab') this.#armedMs = atMs
    return this.#looks.length === MAX_LOOKS ? this.#enough() : this.#step(this.mode === 'grab' ? 'close-hand' : 'hold')
  }

  #enough(): ScanStep {
    if (this.mode === 'release') this.#finished = true
    return this.#step(this.mode === 'grab' ? 'close-hand' : 'hold')
  }
}

function framing(points: Point[], side: Hand, {width, height}: Frame): Hint | null {
  if (!facesPalm(points, side)) return 'turn-over'
  // The palm itself must be in view. Fingertips may leave the picture.
  if ([0, 1, 5, 9, 13, 17].some(i => points[i].x < 0 || points[i].y < 0 || points[i].x > width || points[i].y > height)) return 'inside'
  // A palm tilted far away from the camera looks too narrow for its length.
  const length = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y)
  if (palmWidth(points) < length * 0.4) return 'show-palm'
  return palmWidth(points) < MIN_PALM_PIXELS ? 'closer' : null
}
