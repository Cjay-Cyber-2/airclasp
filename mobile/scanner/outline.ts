import type {Point} from '../src/core/palm.ts'

const COPPER = '#FF986E'
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]
const PALM = [0, 1, 2, 5, 9, 13, 17]
const layer = document.createElement('canvas')

/**
 * One line around the whole hand, built from the tracked joints, with a bright band that
 * runs from wrist to fingertips. `sweep` goes from 0 to 1. Nothing is drawn without a hand.
 */
export function drawOutline(canvas: HTMLCanvasElement, points: Point[] | null, width: number, height: number, sweep: number) {
  for (const target of [canvas, layer]) {
    if (target.width !== width || target.height !== height) Object.assign(target, {width, height})
  }
  const context = canvas.getContext('2d')!
  context.clearRect(0, 0, width, height)
  if (!points) return
  const scale = Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y)
  const line = Math.max(3, width / 240)
  const shape = layer.getContext('2d')!
  shape.globalCompositeOperation = 'source-over'
  shape.clearRect(0, 0, width, height)
  fillHand(shape, points, scale, line)
  shape.globalCompositeOperation = 'destination-out'
  fillHand(shape, points, scale, -line)
  // Colour the line: faint everywhere, bright where the sweep is.
  shape.globalCompositeOperation = 'source-in'
  const glow = shape.createLinearGradient(points[0].x, points[0].y, points[12].x, points[12].y)
  const at = Math.min(Math.max(sweep, 0), 1)
  const band = at < 1 ? [Math.max(0, at - 0.3), at, Math.min(1, at + 0.02)] : [0, 1, 1]
  glow.addColorStop(band[0], COPPER + (at < 1 ? '55' : 'FF'))
  glow.addColorStop(band[1], COPPER)
  glow.addColorStop(band[2], COPPER + (at < 1 ? '55' : 'FF'))
  shape.fillStyle = glow
  shape.fillRect(0, 0, width, height)
  context.drawImage(layer, 0, 0)
}

export function fillHand(context: CanvasRenderingContext2D, points: Point[], scale: number, grow: number) {
  context.fillStyle = context.strokeStyle = '#fff'
  context.lineJoin = context.lineCap = 'round'
  context.lineWidth = Math.max(1, scale * 0.3 + grow)
  context.beginPath()
  PALM.forEach((joint, i) => context[i ? 'lineTo' : 'moveTo'](points[joint].x, points[joint].y))
  context.closePath()
  context.fill()
  context.stroke()
  FINGERS.forEach((joints, finger) => {
    context.lineWidth = Math.max(1, scale * (finger === 0 || finger === 4 ? 0.21 : 0.24) + grow)
    context.beginPath()
    joints.forEach((joint, i) => context[i ? 'lineTo' : 'moveTo'](points[joint].x, points[joint].y))
    context.stroke()
  })
}
