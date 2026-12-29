import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react'
import {AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View} from 'react-native'
import Svg, {Path} from 'react-native-svg'
import {art} from './art.ts'
import {color, motionMs} from './theme.ts'

export const native = Platform.OS !== 'web'

const Still = createContext(false)
export const useStill = () => useContext(Still)

/** Follows the phone's "reduce motion" setting for everything inside it. */
export function MotionSetting({children}: {children: ReactNode}) {
  const [still, setStill] = useState(false)
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill)
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill)
    return () => listener.remove()
  }, [])
  return <Still.Provider value={still}>{children}</Still.Provider>
}

/** Runs once when a screen arrives. A plain fade under reduced motion. */
export function Arrive({children, from = 18, delay = 0, fill}: {children: ReactNode; from?: number; delay?: number; fill?: boolean}) {
  const still = useStill()
  const value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const arrive = Animated.timing(value, {
      toValue: 1, delay: still ? 0 : delay, duration: still ? motionMs.reducedFade : 320,
      easing: Easing.out(Easing.cubic), useNativeDriver: native,
    })
    arrive.start()
    return () => arrive.stop()
  }, [still, value, delay])
  return (
    <Animated.View style={[fill && {flex: 1}, {opacity: value, transform: still ? [] : [
      {translateY: value.interpolate({inputRange: [0, 1], outputRange: [from, 0]})},
    ]}]}>
      {children}
    </Animated.View>
  )
}

const creases = [...art['brand/mark'].matchAll(/[MC][^Z"]+Z/g)].map(([path]) => path)
const directions = [[-14, -12], [9, -8], [14, 13]] as const

/** `loop` works, `clasp` comes together once, `apart` stays open, `rest` is the plain mark. */
export type Mood = 'loop' | 'clasp' | 'apart' | 'rest'

/**
 * The three creases of the mark. They part and clasp while something is going on, close for
 * good when it worked, and stay apart when it did not. They never move the payment along.
 */
export function Creases({size, tint = color.copper, mood = 'loop', label}: {size: number; tint?: string; mood?: Mood; label?: string}) {
  const still = useStill()
  const value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (mood === 'rest' || (still && mood !== 'apart')) return value.setValue(0)
    if (mood === 'loop') {
      value.setValue(0)
      const loop = Animated.loop(Animated.timing(value, {
        toValue: 1, duration: motionMs.spinner, easing: Easing.linear, useNativeDriver: native,
      }))
      loop.start()
      return () => loop.stop()
    }
    value.setValue(mood === 'clasp' ? 1.6 : 0)
    const settle = Animated.spring(value, {toValue: mood === 'clasp' ? 0 : 0.6, speed: 7, bounciness: 9, useNativeDriver: native})
    settle.start()
    return () => settle.stop()
  }, [still, mood, value])
  return (
    <View accessible={!!label} accessibilityRole={label ? 'progressbar' : undefined} accessibilityLabel={label}
      accessibilityElementsHidden={!label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      style={{width: size, height: size}}>
      {creases.map((d, i) => {
        const [x, y] = directions[i]
        const at = i * 0.055
        const travel = (peak: number) => mood !== 'loop' ? Animated.multiply(value, peak) : value.interpolate({
          inputRange: [0, 0.04 + at, 0.20 + at, 0.33 + at, 0.46 + at, 0.64 + at, 0.75 + at, 1],
          outputRange: [0, 0, 0.56 * peak, peak, 0.72 * peak, -0.045 * peak, 0, 0],
        })
        return (
          <Animated.View key={i} style={[StyleSheet.absoluteFill, {
            transform: [{translateX: travel(x * size / 112)}, {translateY: travel(y * size / 112)}],
          }]}>
            <Svg width={size} height={size} viewBox="-6 -6 112 112"><Path d={d} fill={tint}/></Svg>
          </Animated.View>
        )
      })}
    </View>
  )
}

export const Spinner = ({size = 64, tint}: {size?: number; tint?: string}) =>
  <Creases size={size} tint={tint} label="Loading Airclasp"/>
