import {useEffect, useState} from 'react'
import Svg, {Circle, Path, Polyline} from 'react-native-svg'
import type {Point} from '../core/palm.ts'
import {handPoints} from '../core/synthetic-hand.ts'
import {useStill} from './motion.tsx'
import {color} from './theme.ts'

const SIZE = {width: 480, height: 640}
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]
const PALM = [0, 1, 2, 5, 9, 13, 17]

/** A plain filled hand from the reader's 21 points. No lines, no joints. */
export function HandShape({points, tint = color.cream, shade = color.obsidian}: {points: Point[]; tint?: string; shade?: string}) {
  const width = Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y)
  const at = (indexes: number[]) => indexes.map(i => `${points[i].x},${points[i].y}`).join(' ')
  const folded = Math.hypot(points[12].x - points[0].x, points[12].y - points[0].y) < Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y) * 1.25
  return (
    <>
      <Path d={`M${at(PALM).replaceAll(' ', 'L')}Z`} fill={tint} stroke={tint} strokeWidth={width * 0.34} strokeLinejoin="round"/>
      {FINGERS.map((finger, i) => (
        <Polyline key={i} points={at(finger)} fill="none" stroke={tint} strokeLinecap="round" strokeLinejoin="round"
          strokeWidth={width * (i === 0 ? 0.3 : i === 4 ? 0.23 : 0.27)}/>
      ))}
      {folded && [8, 12, 16].map((tip, i) => {
        // Small gaps between the folded fingers, so a fist reads as a fist.
        const next = [12, 16, 20][i]
        const [x, y] = [(points[tip].x + points[next].x) / 2, (points[tip].y + points[next].y) / 2]
        return <Circle key={tip} cx={x} cy={y - width * 0.1} r={width * 0.035} fill={shade}/>
      })}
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
