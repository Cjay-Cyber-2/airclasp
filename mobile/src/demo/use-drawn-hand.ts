import {useEffect, useRef, useState} from 'react'
import type {ScannerProps} from '../screens/context.ts'
import {FRAME_MS, drawnFrame, newScan, type DrawnFrame} from './drawn-frames.ts'

const ACTIONS = {enroll: 'Show the drawn hand', grab: 'Show it, then close it', release: 'Show the fist, then open it'}

/** Plays a drawn hand through the same scanner rules as a camera, once `show` is called. */
export function useDrawnHand({mode, person, onHint, onPalms}: Pick<ScannerProps, 'mode' | 'onHint' | 'onPalms'> & {person: number},
  onFrame: (frame: DrawnFrame, index: number) => void) {
  const [shown, setShown] = useState(false)
  const latest = useRef({onHint, onPalms, onFrame})
  latest.current = {onHint, onPalms, onFrame}
  useEffect(() => {
    if (!shown) return latest.current.onHint(mode === 'release' ? 'show-fist' : 'show-palm', 0)
    const scan = newScan(mode)
    let index = 0
    const timer = setInterval(() => {
      const frame = drawnFrame(mode, person, index++)
      latest.current.onFrame(frame, index)
      const {hint, captured, palms} = scan(frame)
      latest.current.onHint(hint, captured)
      if (!palms) return
      clearInterval(timer)
      latest.current.onPalms(palms, true)
    }, FRAME_MS)
    return () => clearInterval(timer)
  }, [shown, mode, person])
  return {shown, action: ACTIONS[mode], show: () => setShown(true)}
}
