// Palm-crease matching. A classical method (competitive coding of line directions, after
// Kong and Zhang, 2004), not a trained or certified biometric. The threshold below has
// not been calibrated on real users. See docs/STATUS.md.

export type Point = {x: number; y: number}
export type GrayImage = {data: Uint8ClampedArray | Uint8Array; width: number; height: number}
export type Hand = 'left' | 'right'
export type Pose = 'open' | 'fist' | 'other'
/** One look at a palm, coded at a few slight turns and sizes so hands need not line up exactly. */
export type PalmCode = {hand: Hand; cells: string[]}
export type PalmTemplate = {hand: Hand; samples: string[]; createdAtMs: number}

export const ROI_SIZE = 128
const GRID = 32
const DIRECTIONS = 6
const KERNEL = 17
const MAX_SHIFT = 4
const TURNS = [0, -8, 8]
const SIZES = [1, 0.9, 1.12]
/** Unrelated line patterns land near 0.5. Lower is more alike. */
export const MATCH_THRESHOLD = 0.4
export const MIN_SHARPNESS = 9
export const MIN_PALM_PIXELS = 90

const WRIST = 0
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Uses finger length from the wrist, so it holds at any rotation. */
export function classifyPose(points: Point[]): Pose {
  if (points.length !== 21) return 'other'
  const wrist = points[WRIST]
  let extended = 0
  let curled = 0
  for (const [knuckle, middle, tip] of FINGERS) {
    const reach = distance(points[tip], wrist)
    if (reach > distance(points[middle], wrist) * 1.12 && reach > distance(points[knuckle], wrist) * 1.35) extended++
    else if (reach < distance(points[middle], wrist) * 1.02) curled++
  }
  if (extended === 4) return 'open'
  return curled === 4 ? 'fist' : 'other'
}

/** True when the inside of the hand faces the camera. `hand` is the person's own left or right. */
export function facesPalm(points: Point[], hand: Hand): boolean {
  const [wrist, index, little] = [points[0], points[5], points[17]]
  const cross = (index.x - wrist.x) * (little.y - wrist.y) - (index.y - wrist.y) * (little.x - wrist.x)
  return hand === 'right' ? cross > 0 : cross < 0
}

export const palmWidth = (points: Point[]) => distance(points[5], points[17])

/**
 * Cut a square of palm that keeps its place and angle as the hand moves. The square hangs
 * from the knuckle line toward the wrist. Left hands are mirrored onto the same layout.
 */
export function extractPalm(image: GrayImage, points: Point[]): Uint8Array {
  const [index, little, wrist] = [points[5], points[17], points[0]]
  const across = {x: little.x - index.x, y: little.y - index.y}
  const middle = {x: (index.x + little.x) / 2, y: (index.y + little.y) / 2}
  let down = {x: -across.y, y: across.x}
  if (down.x * (wrist.x - middle.x) + down.y * (wrist.y - middle.y) < 0) down = {x: -down.x, y: -down.y}
  const out = new Uint8Array(ROI_SIZE * ROI_SIZE)
  for (let row = 0; row < ROI_SIZE; row++) {
    for (let column = 0; column < ROI_SIZE; column++) {
      const u = 0.02 + 0.96 * column / (ROI_SIZE - 1)
      const v = 0.12 + 0.96 * row / (ROI_SIZE - 1)
      out[row * ROI_SIZE + column] =
        sample(image, index.x + across.x * u + down.x * v, index.y + across.y * u + down.y * v)
    }
  }
  return out
}

function sample(image: GrayImage, x: number, y: number): number {
  const left = Math.min(Math.max(Math.floor(x), 0), image.width - 2)
  const top = Math.min(Math.max(Math.floor(y), 0), image.height - 2)
  const fx = Math.min(Math.max(x - left, 0), 1)
  const fy = Math.min(Math.max(y - top, 0), 1)
  const at = top * image.width + left
  const {data, width} = image
  return (data[at] * (1 - fx) + data[at + 1] * fx) * (1 - fy) +
    (data[at + width] * (1 - fx) + data[at + width + 1] * fx) * fy
}

/** Average edge strength. Low values mean blur or a hand with no visible lines. */
export function sharpness(palm: Uint8Array): number {
  let total = 0
  for (let y = 2; y < ROI_SIZE - 2; y += 2) {
    for (let x = 2; x < ROI_SIZE - 2; x += 2) {
      const at = y * ROI_SIZE + x
      const edge = 4 * palm[at] - palm[at - 2] - palm[at + 2] - palm[at - 2 * ROI_SIZE] - palm[at + 2 * ROI_SIZE]
      total += edge * edge
    }
  }
  return total / ((ROI_SIZE / 2 - 2) ** 2)
}

const kernels = Array.from({length: DIRECTIONS}, (_, direction) => {
  const angle = direction * Math.PI / DIRECTIONS
  const half = (KERNEL - 1) / 2
  const weights = new Float32Array(KERNEL * KERNEL)
  let mean = 0
  for (let y = -half; y <= half; y++) {
    for (let x = -half; x <= half; x++) {
      const along = x * Math.cos(angle) + y * Math.sin(angle)
      const over = -x * Math.sin(angle) + y * Math.cos(angle)
      const value = Math.exp(-(along * along / 50 + over * over / 12)) * Math.cos(over * 0.62)
      weights[(y + half) * KERNEL + x + half] = value
      mean += value / (KERNEL * KERNEL)
    }
  }
  return weights.map(weight => weight - mean)
})

/** For each cell, the direction of the strongest dark line. No picture can be rebuilt as a photo. */
export function encodePalm(palm: Uint8Array): string {
  const half = (KERNEL - 1) / 2
  const step = ROI_SIZE / GRID
  let cells = ''
  for (let row = 0; row < GRID; row++) {
    for (let column = 0; column < GRID; column++) {
      const centerY = Math.min(Math.max(row * step + step / 2, half), ROI_SIZE - 1 - half)
      const centerX = Math.min(Math.max(column * step + step / 2, half), ROI_SIZE - 1 - half)
      let best = 0
      let darkest = Infinity
      for (let direction = 0; direction < DIRECTIONS; direction++) {
        const weights = kernels[direction]
        let response = 0
        for (let y = 0; y < KERNEL; y++) {
          const line = (centerY - half + y) * ROI_SIZE + centerX - half
          for (let x = 0; x < KERNEL; x++) response += palm[line + x] * weights[y * KERNEL + x]
        }
        if (response < darkest) { darkest = response; best = direction }
      }
      cells += best
    }
  }
  return cells
}

/** The first code is the plain view. The rest are the same view turned or resized a little. */
export const describePalm = (image: GrayImage, points: Point[]): string[] =>
  TURNS.flatMap(turn => SIZES.map(size => encodePalm(extractPalm(image, nudge(points, turn, size)))))

function nudge(points: Point[], degrees: number, size: number): Point[] {
  const angle = degrees * Math.PI / 180
  const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size]
  const center = {x: (points[5].x + points[17].x) / 2, y: (points[5].y + points[17].y) / 2}
  return points.map(({x, y}) => ({
    x: center.x + (x - center.x) * cos - (y - center.y) * sin,
    y: center.y + (x - center.x) * sin + (y - center.y) * cos,
  }))
}

/** 0 is identical, about 0.5 is unrelated. Small shifts between captures are allowed. */
export function palmDistance(a: string, b: string): number {
  if (!validCells(a) || !validCells(b)) return 1
  let best = 1
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) {
    for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
      let total = 0
      let count = 0
      for (let y = Math.max(0, -dy); y < Math.min(GRID, GRID - dy); y++) {
        for (let x = Math.max(0, -dx); x < Math.min(GRID, GRID - dx); x++) {
          const gap = Math.abs(a.charCodeAt(y * GRID + x) - b.charCodeAt((y + dy) * GRID + x + dx))
          total += Math.min(gap, DIRECTIONS - gap)
          count++
        }
      }
      best = Math.min(best, total / count / (DIRECTIONS / 2))
    }
  }
  return best
}

const validCells = (cells: unknown) => typeof cells === 'string' && /^[0-5]{1024}$/.test(cells)

/** Enrollment keeps several looks at one hand and refuses a set that disagrees with itself. */
export function buildTemplate(captures: PalmCode[], nowMs: number): PalmTemplate {
  if (captures.length < 3) throw new Error('Capture your palm three times')
  if (captures.some(c => c.hand !== captures[0].hand)) throw new Error('Use the same hand each time')
  const samples = captures.map(capture => capture.cells[0])
  captures.forEach((capture, i) => {
    if (samples.some((sample, j) => j !== i && closest([sample], capture) > MATCH_THRESHOLD)) {
      throw new Error('Those scans did not agree. Hold your palm flat in better light')
    }
  })
  return {hand: captures[0].hand, samples, createdAtMs: nowMs}
}

const closest = (samples: string[], capture: PalmCode): number =>
  Math.min(...samples.flatMap(sample => capture.cells.map(cells => palmDistance(sample, cells))))

export function matchesPalm(template: Pick<PalmTemplate, 'hand' | 'samples'>, capture: PalmCode): boolean {
  const readable = Array.isArray(capture.cells) && capture.cells.length > 0 &&
    capture.cells.length <= TURNS.length * SIZES.length
  return readable && capture.hand === template.hand && closest(template.samples, capture) <= MATCH_THRESHOLD
}
