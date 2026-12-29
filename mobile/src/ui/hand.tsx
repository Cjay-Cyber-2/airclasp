import {useEffect, useState} from 'react'
import {Image, View} from 'react-native'
import copper0 from '../../../assets/hand/copper-0.webp'
import copper1 from '../../../assets/hand/copper-1.webp'
import copper2 from '../../../assets/hand/copper-2.webp'
import copper3 from '../../../assets/hand/copper-3.webp'
import copper4 from '../../../assets/hand/copper-4.webp'
import copper5 from '../../../assets/hand/copper-5.webp'
import copper6 from '../../../assets/hand/copper-6.webp'
import copper7 from '../../../assets/hand/copper-7.webp'
import cream0 from '../../../assets/hand/cream-0.webp'
import cream1 from '../../../assets/hand/cream-1.webp'
import cream2 from '../../../assets/hand/cream-2.webp'
import cream3 from '../../../assets/hand/cream-3.webp'
import cream4 from '../../../assets/hand/cream-4.webp'
import cream5 from '../../../assets/hand/cream-5.webp'
import cream6 from '../../../assets/hand/cream-6.webp'
import cream7 from '../../../assets/hand/cream-7.webp'
import {useStill} from './motion.tsx'

/** Open palm first, closed fist last. */
const FRAMES = {
  copper: [copper0, copper1, copper2, copper3, copper4, copper5, copper6, copper7],
  cream: [cream0, cream1, cream2, cream3, cream4, cream5, cream6, cream7],
}
const FIST = FRAMES.copper.length - 1
const FRAME_MS = 45
const HOLD_MS = 1100

/** A hand that closes or opens, one picture at a time, until it matches `closed`. */
export function Hand({closed, size, tint = 'copper'}: {closed: boolean; size: number; tint?: keyof typeof FRAMES}) {
  const still = useStill()
  const end = closed ? FIST : 0
  const [frame, setFrame] = useState(end)
  useEffect(() => {
    if (frame === end) return
    if (still) return setFrame(end)
    const timer = setTimeout(() => setFrame(frame + Math.sign(end - frame)), FRAME_MS)
    return () => clearTimeout(timer)
  }, [frame, end, still])
  // Every picture stays mounted, so none of them blinks while it loads.
  return (
    <View accessible={false} style={{width: size, height: size}}>
      {FRAMES[tint].map((source, i) =>
        <Image key={i} source={source} fadeDuration={0} style={{position: 'absolute', width: size, height: size, opacity: i === frame ? 1 : 0}}/>)}
    </View>
  )
}

/** Shows what to do: hold open, hold closed, close, or open again. */
export function HandSign({pose, size, tint}: {pose: 'open' | 'fist' | 'closing' | 'opening'; size: number; tint?: keyof typeof FRAMES}) {
  const still = useStill()
  const moving = pose === 'closing' || pose === 'opening'
  const end = pose === 'closing' || pose === 'fist'
  const [closed, setClosed] = useState(end)
  useEffect(() => {
    setClosed(end)
    if (!moving || still) return
    const timer = setInterval(() => setClosed(now => !now), HOLD_MS)
    return () => clearInterval(timer)
  }, [end, moving, still])
  return <Hand closed={closed} size={size} tint={tint}/>
}
