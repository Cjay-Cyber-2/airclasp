import {useEffect, useRef, useState} from 'react'
import {View} from 'react-native'
import {drawOutline, fillHand} from '../../scanner/outline.ts'
import {hearScanner} from '../app/scanner-messages.ts'
import type {ScannerProps} from '../screens/context.ts'
import {Button, Text} from '../ui/parts.tsx'
import {FRAME_MS, SIZE, drawnFrame, newScan, type DrawnFrame} from './drawn-frames.ts'

/** The real palm reader, using this computer's camera. */
export function CameraHand(props: ScannerProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow) hearScanner(String(event.data), latest.current)
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [])
  return <iframe ref={frame} title="Palm reader" allow="camera" src={`/scanner/index.html#mode=${props.mode}&facing=user`}
    style={{border: 0, width: '100%', height: '100%', position: 'absolute', inset: 0}}/>
}

const ACTIONS = {enroll: 'Show the drawn hand', grab: 'Show it, then close it', release: 'Show the fist, then open it'}

/** A drawn hand for people without a camera. Same reader rules, clearly labelled. */
export function DrawnHand({person, mode, onHint, onPalms}: ScannerProps & {person: number}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [shown, setShown] = useState(false)
  const latest = useRef({onHint, onPalms})
  latest.current = {onHint, onPalms}
  useEffect(() => {
    if (!shown) return latest.current.onHint(mode === 'release' ? 'show-fist' : 'show-palm', 0)
    const scan = newScan(mode)
    let index = 0
    const timer = setInterval(() => {
      const frame = drawnFrame(mode, person, index++)
      paint(canvas.current!, frame, index / 12)
      const {hint, captured, palms} = scan(frame)
      latest.current.onHint(hint, captured)
      if (!palms) return
      clearInterval(timer)
      latest.current.onPalms(palms, true)
    }, FRAME_MS)
    return () => clearInterval(timer)
  }, [shown, mode, person])
  return (
    <View style={{position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 12}}>
      <canvas ref={canvas} aria-hidden="true" style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain'}}/>
      {!shown && <Button label={ACTIONS[mode]} kind="primary" onPress={() => setShown(true)}/>}
      <Text kind="metadata" tone="muted" style={{position: 'absolute', top: 12, fontSize: 12}}>Simulated hand</Text>
    </View>
  )
}

const skin = typeof document === 'undefined' ? null : document.createElement('canvas')

function paint(canvas: HTMLCanvasElement, {image, pose, hand}: DrawnFrame, sweep: number) {
  drawOutline(canvas, hand!.points, SIZE.width, SIZE.height, sweep)
  if (pose === 'fist') return
  Object.assign(skin!, SIZE)
  const context = skin!.getContext('2d')!
  const {points} = hand!
  fillHand(context, points, Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y), 0)
  const pixels = context.getImageData(0, 0, SIZE.width, SIZE.height)
  for (let i = 0; i < image.data.length; i++) {
    const tone = image.data[i]
    pixels.data.set([tone, tone * 0.66, tone * 0.52], i * 4)
    pixels.data[i * 4 + 3] *= tone > 60 ? 0.75 : 0
  }
  context.putImageData(pixels, 0, 0)
  const target = canvas.getContext('2d')!
  target.globalCompositeOperation = 'destination-over'
  target.drawImage(skin!, 0, 0)
  target.globalCompositeOperation = 'source-over'
}
