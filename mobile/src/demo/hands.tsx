import {useEffect, useRef} from 'react'
import {View} from 'react-native'
import {drawOutline, fillHand} from '../../scanner/outline.ts'
import {hearScanner} from '../app/scanner-messages.ts'
import type {ScannerProps} from '../screens/context.ts'
import {Button, Text} from '../ui/parts.tsx'
import {SIZE, type DrawnFrame} from './drawn-frames.ts'
import {useDrawnHand} from './use-drawn-hand.ts'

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

/** A drawn hand for people without a camera. Same reader rules, clearly labelled. */
export function DrawnHand(props: ScannerProps & {person: number}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const {shown, action, show} = useDrawnHand(props, (frame, index) => paint(canvas.current!, frame, index / 12))
  return (
    <View style={{position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 12}}>
      <canvas ref={canvas} aria-hidden="true" style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain'}}/>
      {!shown && <Button label={action} kind="primary" onPress={show}/>}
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
