import {useEffect, useRef} from 'react'
import {hearScanner} from '../app/scanner-messages.ts'
import type {ScannerProps} from '../screens/context.ts'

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
  if (!props.live) return null
  return <iframe ref={frame} title="Palm reader" allow="camera" src={`/scanner/index.html#mode=${props.mode}&facing=${props.facing}`}
    style={{border: 0, width: '100%', height: '100%', position: 'absolute', inset: 0}}/>
}
