// Palm-line matching. A classical method (directions of the dark lines, after Kong and Zhang's
// competitive code, 2004), not a trained or certified biometric. The threshold was chosen on
// public research photos of palms, not on a large trial of this app. See docs/STATUS.md.

export type Point = {x: number; y: number}
export type GrayImage = {data: Uint8ClampedArray | Uint8Array; width: number; height: number}
export type Hand = 'left' | 'right'
export type Pose = 'open' | 'fist' | 'other'
/** One gesture: up to `MAX_LOOKS` codes of the same palm, each from its own camera frame. */
export type PalmCode = {hand: Hand; cells: string[]}
export type PalmTemplate = {version: number; hand: Hand; samples: string[]; createdAtMs: number}

export const ROI_SIZE = 128
const GRID = 32
const CELLS = GRID * GRID
const DIRECTIONS = 6
const KERNEL = 23
/** Lower is more alike. The same palm lands near 0.15. In testing the closest stranger reached 0.297. */
export const MATCH_THRESHOLD = 0.28
/** One look this close settles it. Otherwise two separate looks must agree. */
export const SURE_THRESHOLD = 0.25
export const MAX_LOOKS = 4
/** Goes up when the code itself changes, so an older saved palm is read again. */
export const PALM_VERSION = 2
export const MIN_SHARPNESS = 2.5
export const MIN_PALM_PIXELS = 70

const WRIST = 0
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Uses finger length from the wrist, so it holds at any rotation. One finger may disagree. */
export function classifyPose(points: Point[]): Pose {
  if (points.length !== 21) return 'other'
  const wrist = points[WRIST]
  let extended = 0
  let curled = 0
  for (const [knuckle, middle, tip] of FINGERS) {
    const reach = distance(points[tip], wrist)
    if (reach > distance(points[middle], wrist) * 1.1 && reach > distance(points[knuckle], wrist) * 1.3) extended++
    else if (reach < distance(points[middle], wrist) * 1.04) curled++
  }
  if (extended >= 3 && !curled) return 'open'
  return curled >= 3 && !extended ? 'fist' : 'other'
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
      // Four samples per pixel, because a near hand has more camera pixels than the square has.
      let total = 0
      for (const [du, dv] of QUARTERS) {
        total += sample(image, index.x + across.x * (u + du) + down.x * (v + dv), index.y + across.y * (u + du) + down.y * (v + dv))
      }
      out[row * ROI_SIZE + column] = total / 4
    }
  }
  return out
}

const QUARTER = 0.24 / ROI_SIZE
const QUARTERS = [[-QUARTER, -QUARTER], [QUARTER, -QUARTER], [-QUARTER, QUARTER], [QUARTER, QUARTER]] as const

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
      const value = Math.exp(-(along * along / 72 + over * over / 20.5)) * Math.cos(over * 2 * Math.PI / 13)
      weights[(y + half) * KERNEL + x + half] = value
      mean += value / (KERNEL * KERNEL)
    }
  }
  return weights.map(weight => weight - mean)
})

/** Evens out shadows and torch light: each pixel becomes its difference from the skin around it. */
function evenOut(palm: Uint8Array): Float32Array {
  const RADIUS = 14
  const side = ROI_SIZE + 1
  const sums = new Float64Array(side * side)
  const squares = new Float64Array(side * side)
  for (let y = 0; y < ROI_SIZE; y++) {
    for (let x = 0; x < ROI_SIZE; x++) {
      const [value, at] = [palm[y * ROI_SIZE + x], (y + 1) * side + x + 1]
      sums[at] = value + sums[at - 1] + sums[at - side] - sums[at - side - 1]
      squares[at] = value * value + squares[at - 1] + squares[at - side] - squares[at - side - 1]
    }
  }
  const even = new Float32Array(ROI_SIZE * ROI_SIZE)
  for (let y = 0; y < ROI_SIZE; y++) {
    const [top, bottom] = [Math.max(0, y - RADIUS) * side, Math.min(ROI_SIZE, y + RADIUS + 1) * side]
    for (let x = 0; x < ROI_SIZE; x++) {
      const [left, right] = [Math.max(0, x - RADIUS), Math.min(ROI_SIZE, x + RADIUS + 1)]
      const count = (bottom - top) / side * (right - left)
      const over = (table: Float64Array) => (table[bottom + right] - table[bottom + left] - table[top + right] + table[top + left]) / count
      const mean = over(sums)
      even[y * ROI_SIZE + x] = (palm[y * ROI_SIZE + x] - mean) / (Math.sqrt(Math.max(0, over(squares) - mean * mean)) + 2)
    }
  }
  return even
}

/**
 * For each cell, the direction of the strongest dark line and whether that line is clear (6 is
 * added) or faint. This is a map of line directions, not a picture.
 */
export function encodePalm(palm: Uint8Array): string {
  const even = evenOut(palm)
  const half = (KERNEL - 1) / 2
  const step = ROI_SIZE / GRID
  const directions = new Uint8Array(CELLS)
  const strengths = new Float32Array(CELLS)
  for (let row = 0; row < GRID; row++) {
    for (let column = 0; column < GRID; column++) {
      const centerY = Math.min(Math.max(row * step + step / 2, half), ROI_SIZE - 1 - half)
      const centerX = Math.min(Math.max(column * step + step / 2, half), ROI_SIZE - 1 - half)
      const cell = row * GRID + column
      let darkest = Infinity
      let mean = 0
      for (let direction = 0; direction < DIRECTIONS; direction++) {
        const weights = kernels[direction]
        let response = 0
        for (let y = 0; y < KERNEL; y++) {
          const line = (centerY - half + y) * ROI_SIZE + centerX - half
          for (let x = 0; x < KERNEL; x++) response += even[line + x] * weights[y * KERNEL + x]
        }
        mean += response / DIRECTIONS
        if (response < darkest) { darkest = response; directions[cell] = direction }
      }
      strengths[cell] = mean - darkest
    }
  }
  const middle = Float32Array.from(strengths).sort()[CELLS / 2]
  return Array.from(directions, (direction, i) => (direction + (strengths[i] > middle ? DIRECTIONS : 0)).toString(12)).join('')
}

export const describePalm = (image: GrayImage, points: Point[]): string => encodePalm(extractPalm(image, points))

// Two photos of one hand never line up, so the saved code is tried turned, resized, squeezed
// (a tilted hand) and moved. Each entry says which saved cell lands on each cell, or -1.
const WARPS = [-10, -5, 0, 5, 10].flatMap(turn => [0.88, 1, 1.13].flatMap(size => [0.8, 0.9, 1, 1.12].map(squeeze => {
  const [cos, sin] = [Math.cos(turn * Math.PI / 180) * size, Math.sin(turn * Math.PI / 180) * size]
  const middle = (GRID - 1) / 2
  return Int16Array.from({length: CELLS}, (_, cell) => {
    const [x, y] = [cell % GRID - middle, Math.floor(cell / GRID) - middle]
    const column = Math.round((x * cos - y * sin) * squeeze + middle)
    const row = Math.round(x * sin + y * cos + middle)
    return column < 0 || row < 0 || column >= GRID || row >= GRID ? -1 : row * GRID + column
  })
})))
/** Clear lines count four times as much as faint ones. */
const FAINT = 0.25
const WEIGHT = new Float32Array(144)
const COST = new Float32Array(144)
for (let a = 0; a < 12; a++) {
  for (let b = 0; b < 12; b++) {
    const gap = Math.abs(a % DIRECTIONS - b % DIRECTIONS)
    const weight = (a < DIRECTIONS ? FAINT : 1) * (b < DIRECTIONS ? FAINT : 1)
    WEIGHT[a * 12 + b] = weight
    COST[a * 12 + b] = weight * Math.min(gap, DIRECTIONS - gap) / (DIRECTIONS / 2)
  }
}

/** Compares every `skip`th cell with the saved code warped and moved by (dx, dy). */
function compare(saved: Uint8Array, seen: Uint8Array, warp: Int16Array, dx: number, dy: number, skip: number): number {
  let cost = 0
  let weight = 0
  for (let y = Math.max(0, -dy); y < Math.min(GRID, GRID - dy); y += skip) {
    for (let x = Math.max(0, -dx); x < Math.min(GRID, GRID - dx); x += skip) {
      const from = warp[y * GRID + x]
      if (from < 0) continue
      const pair = saved[from] * 12 + seen[(y + dy) * GRID + x + dx]
      cost += COST[pair]
      weight += WEIGHT[pair]
    }
  }
  return weight ? cost / weight : 1
}

const readCells = (cells: unknown): Uint8Array | null =>
  typeof cells === 'string' && /^[0-9ab]{1024}$/.test(cells) ? Uint8Array.from(cells, cell => parseInt(cell, 12)) : null

/** 0 is identical, about 0.39 is another palm. A rough pass finds the best placements to check in full. */
export function palmDistance(a: string, b: string): number {
  const [saved, seen] = [readCells(a), readCells(b)]
  if (!saved || !seen) return 1
  const rough = WARPS.flatMap(warp => {
    let best = {warp, dx: 0, dy: 0, distance: 1}
    for (let dy = -4; dy <= 4; dy += 2) {
      for (let dx = -4; dx <= 4; dx += 2) {
        const distance = compare(saved, seen, warp, dx, dy, 2)
        if (distance < best.distance) best = {warp, dx, dy, distance}
      }
    }
    return best
  }).sort((one, two) => one.distance - two.distance).slice(0, 5)
  let best = 1
  for (const {warp, dx, dy} of rough) {
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) best = Math.min(best, compare(saved, seen, warp, dx + x, dy + y, 1))
    }
  }
  return best
}

/** Enrollment keeps several looks at one hand and refuses a set that disagrees with itself. */
export function buildTemplate(captures: PalmCode[], nowMs: number): PalmTemplate {
  if (captures.length < 3) throw new Error('Capture your palm three times')
  const samples = captures.map(capture => capture.cells[0])
  samples.forEach((sample, i) => {
    if (!samples.some((other, j) => j !== i && palmDistance(other, sample) <= MATCH_THRESHOLD)) {
      throw new Error('Those scans did not agree. Hold your palm flat in better light')
    }
  })
  return {version: PALM_VERSION, hand: captures[0].hand, samples, createdAtMs: nowMs}
}

/**
 * True when one look is very close to a saved sample, or two looks are close enough. The lines
 * decide, not the left or right label.
 */
export function matchesPalm(template: Pick<PalmTemplate, 'samples'>, capture: PalmCode): boolean {
  if (!Array.isArray(capture.cells) || capture.cells.length > MAX_LOOKS) return false
  let close = 0
  for (const look of new Set(capture.cells)) {
    let best = 1
    for (const sample of template.samples) {
      best = Math.min(best, palmDistance(sample, look))
      if (best <= SURE_THRESHOLD) return true
    }
    if (best <= MATCH_THRESHOLD && ++close === 2) return true
  }
  return false
}
