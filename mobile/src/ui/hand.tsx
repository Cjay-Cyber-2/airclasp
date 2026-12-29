import {useEffect, useState} from 'react'
import Svg, {Path, Polyline} from 'react-native-svg'
import type {Point} from '../core/palm.ts'
import {handPoints} from '../core/synthetic-hand.ts'
import {useStill} from './motion.tsx'
import {color} from './theme.ts'

const SIZE = {width: 480, height: 640}
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]
const PALM = [0, 1, 2, 5, 9, 13, 17]
// A fist covers the thumb side of the palm, so nothing may show past the thumb.
const FIST_PALM = [0, 1, 5, 9, 13, 17]

/** A plain filled hand from the reader's 21 points. No lines, no joints. */
export function HandShape({points, tint = color.cream, shade = color.obsidian}: {points: Point[]; tint?: string; shade?: string}) {
  const width = Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y)
  const at = (indexes: number[]) => indexes.map(i => `${points[i].x},${points[i].y}`).join(' ')
  const folded = Math.hypot(points[12].x - points[0].x, points[12].y - points[0].y) < Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y) * 1.25
  const palm = <Path d={`M${at(folded ? FIST_PALM : PALM).replaceAll(' ', 'L')}Z`} fill={tint} stroke={tint} strokeWidth={width * (folded ? 0.24 : 0.34)} strokeLinejoin="round"/>
  const stroke = (indexes: number[], thick: number, paint: string, key: string) =>
    <Polyline key={key} points={at(indexes)} fill="none" stroke={paint} strokeLinecap="round" strokeLinejoin="round" strokeWidth={width * thick}/>
  if (!folded) return <>{palm}{FINGERS.map((finger, i) => stroke(finger, i === 0 ? 0.3 : i === 4 ? 0.23 : 0.27, tint, String(i)))}</>
  // Folded fingers sit in front of the palm with a small gap round each, so a fist reads as a fist.
  return (
    <>
      {palm}
      {[4, 3, 2, 1].flatMap(i => {
        const finger = FINGERS[i]
        const thick = i === 4 ? 0.25 : 0.29
        return [stroke(finger, thick + 0.09, shade, `gap${i}`), stroke(finger, thick, tint, `finger${i}`)]
      })}
      {stroke(FINGERS[0].slice(1), 0.37, shade, 'gap0')}
      {stroke(FINGERS[0], 0.28, tint, 'finger0')}
    </>
  )
}

/** Shows what to do: hold open, close, or open again. */
export function HandSign({pose, size, tint, shade}: {pose: 'open' | 'fist' | 'closing' | 'opening'; size: number; tint?: string; shade?: string}) {
  const still = useStill()
  const moving = pose === 'closing' || pose === 'opening'
  const end = pose === 'closing' || pose === 'fist' ? 'fist' : 'open'
  const [shown, setShown] = useState<'open' | 'fist'>(end)
  useEffect(() => {
    setShown(end)
    if (!moving || still) return
    const timer = setInterval(() => setShown(now => now === 'open' ? 'fist' : 'open'), 650)
    return () => clearInterval(timer)
  }, [end, moving, still])
  return (
    <Svg width={size} height={size} viewBox="5 140 400 400">
      <HandShape points={handPoints(shown, SIZE)} tint={tint} shade={shade}/>
    </Svg>
  )
}
