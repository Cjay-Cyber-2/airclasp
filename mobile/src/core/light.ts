import {palmWidth, type Point} from './palm.ts'

/** What the camera should do about the light. It never changes what counts as a matching palm. */
export type LightStep = {
  /** Light the hand. Once true it stays true, so the light never flickers during one scan. */
  lamp: boolean
  /** Brighter above zero, darker below, in the camera's own units (EV). Zero is the camera's own choice. */
  exposure: number
}

/** A tiny grey copy of the camera picture. */
export type SmallFrame = {data: Uint8Array; width: number; height: number}

/** The camera needs a moment after it opens, and its first pictures are often black. */
const SETTLE_MS = 500
const DARK_FOR_MS = 400
/** Average brightness of the whole picture, 0 to 255. A dark room stays below this even with a hand in it. */
const DARK_ROOM = 50
const DARK_PALM = 45
/** The palm lines start to wash out above this. */
const HOT_PALM = 212
/** The camera needs time to act on one change before it is asked for another. */
const EXPOSURE_GAP_MS = 350
const EXPOSURE_STEP = 0.5
const EXPOSURE_LIMIT = 2
/** With no hand for this long, the next one starts from the camera's own choice again. */
const FORGET_MS = 2_500

/** Watches how bright the room and the palm are during one scan. */
export class LightMeter {
  #startMs: number | null = null
  #darkSinceMs: number | null = null
  #changedMs = -Infinity
  #handMs = -Infinity
  #lamp = false
  #exposure = 0

  /** `points` are the hand's landmarks, scaled to the small picture. */
  next(atMs: number, frame: SmallFrame, points: Point[] | null): LightStep {
    this.#startMs ??= atMs
    if (points) this.#handMs = atMs
    if (atMs - this.#startMs >= SETTLE_MS) {
      const room = average(frame, 0, 0, frame.width, frame.height)!
      const palm = points && palmBrightness(frame, points)
      this.#watchDark(atMs, room < DARK_ROOM || (palm !== null && palm < DARK_PALM))
      this.#expose(atMs, palm)
    }
    return {lamp: this.#lamp, exposure: this.#exposure}
  }

  #watchDark(atMs: number, dark: boolean) {
    if (!dark) this.#darkSinceMs = null
    else if (atMs - (this.#darkSinceMs ??= atMs) >= DARK_FOR_MS) this.#lamp = true
  }

  #expose(atMs: number, palm: number | null) {
    if (atMs - this.#changedMs < EXPOSURE_GAP_MS) return
    let next = this.#exposure
    if (palm === null) next = atMs - this.#handMs > FORGET_MS ? 0 : next
    else if (palm > HOT_PALM) next = Math.max(-EXPOSURE_LIMIT, next - EXPOSURE_STEP)
    // A hand in front of a window or a lamp stays dark, because the camera looks at the light behind it.
    else if (palm < DARK_PALM && this.#lamp) next = Math.min(EXPOSURE_LIMIT, next + EXPOSURE_STEP)
    if (next === this.#exposure) return
    this.#exposure = next
    this.#changedMs = atMs
  }
}

function palmBrightness(frame: SmallFrame, points: Point[]): number | null {
  const corners = [0, 5, 9, 13, 17].map(i => points[i])
  const x = corners.reduce((sum, point) => sum + point.x, 0) / corners.length
  const y = corners.reduce((sum, point) => sum + point.y, 0) / corners.length
  const reach = Math.max(1, palmWidth(points) * 0.35)
  return average(frame, x - reach, y - reach, x + reach, y + reach)
}

function average({data, width, height}: SmallFrame, left: number, top: number, right: number, bottom: number): number | null {
  let sum = 0
  let count = 0
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, bottom); y++) {
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, right); x++) {
      sum += data[y * width + x]
      count++
    }
  }
  return count ? sum / count : null
}
