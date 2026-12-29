// A drawn hand for tests, for the "Simulated hand" and for the small hand signs on screen. Its palm
// goes through the same code as a camera frame, and a payment made with it is always labelled.
import type {GrayImage, Point} from './palm.ts'

export type View = {angle?: number; scale?: number; shiftX?: number; shiftY?: number; light?: number; noise?: number; seed?: number}
type Size = {width: number; height: number}

// Right hand, palm to the camera, on a unit where the palm is about 1 wide.
const OPEN: [number, number][] = [
  [0, 1.05], [-0.38, 0.85], [-0.68, 0.55], [-0.92, 0.3], [-1.12, 0.08],
  [-0.45, 0], [-0.52, -0.5], [-0.55, -0.8], [-0.57, -1.05],
  [-0.14, -0.08], [-0.15, -0.65], [-0.15, -0.98], [-0.15, -1.26],
  [0.17, -0.04], [0.21, -0.55], [0.23, -0.86], [0.24, -1.12],
  [0.46, 0.08], [0.57, -0.3], [0.62, -0.54], [0.66, -0.76],
]
const FIST: [number, number][] = OPEN.map(([x, y], i) => {
  if (i < 5) return [[0, 1.05], [-0.38, 0.85], [-0.55, 0.5], [-0.35, 0.28], [-0.1, 0.3]][i] as [number, number]
  const joint = (i - 5) % 4
  const [baseX, baseY] = OPEN[i - joint]
  return [[baseX, baseY], [baseX, baseY - 0.12], [baseX, baseY + 0.16], [baseX * 0.9, baseY + 0.3]][joint] as [number, number]
})

const place = ([x, y]: [number, number], size: Size, view: View): Point => {
  const unit = size.width * 0.32 * (view.scale ?? 1)
  const [cos, sin] = [Math.cos(view.angle ?? 0), Math.sin(view.angle ?? 0)]
  return {
    x: size.width / 2 + (view.shiftX ?? 0) + (x * cos - y * sin) * unit,
    y: size.height * 0.56 + (view.shiftY ?? 0) + (x * sin + y * cos) * unit,
  }
}

export const handPoints = (pose: 'open' | 'fist', size: Size, view: View = {}): Point[] =>
  (pose === 'open' ? OPEN : FIST).map(point => place(point, size, view))

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Curved creases, different for each `person`. */
function creases(person: number) {
  const next = random(person * 7919)
  return Array.from({length: 22}, () => {
    const [x, y, angle] = [next() - 0.5, next() * 0.95, next() * Math.PI]
    const [length, bend] = [0.35 + next() * 0.6, (next() - 0.5) * 0.5]
    return {x, y, angle, length, bend, width: 0.012 + next() * 0.02, depth: 25 + next() * 45}
  })
}

export function drawPalm(person: number, size: Size, view: View = {}): GrayImage {
  const data = new Uint8ClampedArray(size.width * size.height).fill(40)
  const lines = creases(person)
  const noise = random(view.seed ?? 1)
  const unit = size.width * 0.32 * (view.scale ?? 1)
  const [cos, sin] = [Math.cos(view.angle ?? 0), Math.sin(view.angle ?? 0)]
  const [cx, cy] = [size.width / 2 + (view.shiftX ?? 0), size.height * 0.56 + (view.shiftY ?? 0)]
  for (let py = 0; py < size.height; py++) {
    for (let px = 0; px < size.width; px++) {
      const [dx, dy] = [(px - cx) / unit, (py - cy) / unit]
      const [x, y] = [dx * cos + dy * sin, -dx * sin + dy * cos]
      if (Math.abs(x) > 0.75 || y < -0.35 || y > 1.35) continue
      let tone = 175 - 22 * y + 12 * x
      for (const line of lines) {
        const [lx, ly] = [x - line.x, y - line.y]
        const along = lx * Math.cos(line.angle) + ly * Math.sin(line.angle)
        if (Math.abs(along) > line.length / 2) continue
        const over = -lx * Math.sin(line.angle) + ly * Math.cos(line.angle) - line.bend * along * along
        tone -= line.depth * Math.exp(-(over * over) / (2 * line.width * line.width))
      }
      data[py * size.width + px] = tone * (view.light ?? 1) + (noise() - 0.5) * 2 * (view.noise ?? 2)
    }
  }
  return {data, ...size}
}
