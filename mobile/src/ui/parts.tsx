import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react'
import {
  AccessibilityInfo, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text as NativeText, View,
  type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import Svg, {Path, SvgXml} from 'react-native-svg'
import {art} from './art.ts'
import {color, font, minTarget, motionMs, radius, size} from './theme.ts'

export type ArtName = keyof typeof art
const native = Platform.OS !== 'web'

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

type Tone = 'cream' | 'copper' | 'muted' | 'obsidian'
type TextProps = {
  children: ReactNode
  kind?: 'balance' | 'title' | 'action' | 'body' | 'metadata'
  tone?: Tone
  weight?: keyof typeof font
  center?: boolean
  announce?: boolean
  style?: StyleProp<TextStyle>
  numberOfLines?: number
}

export function Text({children, kind = 'body', tone = 'cream', weight = 'medium', center, announce, style, numberOfLines}: TextProps) {
  return (
    <NativeText
      adjustsFontSizeToFit={kind === 'balance'} numberOfLines={numberOfLines} maxFontSizeMultiplier={kind === 'balance' ? 1.2 : 1.6}
      accessibilityRole={kind === 'title' ? 'header' : undefined}
      accessibilityLiveRegion={announce ? 'polite' : undefined}
      style={[{
        color: color[tone], fontFamily: font[weight], fontSize: size[kind],
        lineHeight: Math.round(size[kind] * (kind === 'balance' ? 1.15 : 1.4)),
        textAlign: center ? 'center' : undefined, fontVariant: ['tabular-nums'],
      }, style]}>
      {children}
    </NativeText>
  )
}

export function Art({name, width, height = width, tint, label}: {
  name: ArtName; width: number; height?: number; tint?: string; label?: string
}) {
  // Icons are drawn with one stroke colour, so a tint is a plain swap.
  const xml = tint ? art[name].replace(/#(1B191A|F5EBDD|FF986E)|currentColor/gi, tint) : art[name]
  return (
    <View accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label}
      accessibilityElementsHidden={!label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}>
      <SvgXml xml={xml} width={width} height={height}/>
    </View>
  )
}

export function Button({label, onPress, kind = 'primary', icon, busy, disabled, style}: {
  label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'plain'; icon?: ArtName
  busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>
}) {
  const tone: Tone = kind === 'primary' ? 'obsidian' : kind === 'plain' ? 'muted' : 'cream'
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled: !!off, busy: !!busy}}
      disabled={off} onPress={onPress}
      style={({pressed}) => [styles.button, {
        backgroundColor: kind === 'primary' ? color.copper : kind === 'quiet' ? color.surface : 'transparent',
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      }, style]}>
      {busy ? <Spinner size={22} tint={color[tone]}/> : icon && <Art name={icon} width={22} tint={color[tone]}/>}
      <Text kind="action" tone={tone} weight="semibold">{label}</Text>
    </Pressable>
  )
}

export function IconButton({name, label, onPress}: {name: ArtName; label: string; onPress: () => void}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={({pressed}) => [styles.iconButton, {opacity: pressed ? 0.6 : 1}]}>
      <Art name={name} width={24} tint={color.cream}/>
    </Pressable>
  )
}

/** Either the brand bar with the network label, or a back arrow with a title. */
export function Header({title, onBack, right}: {title?: string; onBack?: () => void; right?: ReactNode}) {
  return (
    <View style={styles.header}>
      {title
        ? <>
            <View style={styles.side}>{onBack && <IconButton name="ui/back" label="Back" onPress={onBack}/>}</View>
            <Text kind="action" weight="semibold" center style={{flex: 1}}>{title}</Text>
            <View style={styles.side}/>
          </>
        : <>
            <Art name="brand/airclasp-on-dark" width={122} height={24} label="Airclasp"/>
            {right ?? <Text kind="metadata" tone="muted" style={{fontSize: 12, letterSpacing: 0.4}}>TESTNET</Text>}
          </>}
    </View>
  )
}

export function Screen({header, children, footer, center}: {
  header: ReactNode; children: ReactNode; footer?: ReactNode; center?: boolean
}) {
  const inset = useSafeAreaInsets()
  return (
    <View style={[styles.screen, {paddingTop: inset.top + 8, paddingBottom: inset.bottom + 24}]}>
      {header}
      <ScrollView style={{flex: 1}} contentContainerStyle={[styles.content, center && {alignItems: 'center'}]}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  )
}

/** Title, one line under it, a picture, and whatever comes below. Used by every step screen. */
export function Moment({title, detail, picture, children, footer, header}: {
  title: string; detail?: string; picture: ReactNode; children?: ReactNode; footer?: ReactNode; header?: ReactNode
}) {
  return (
    <Screen header={header ?? <Header/>} footer={footer} center>
      <Text kind="title" weight="bold" center announce style={{fontSize: 25, marginTop: 24}}>{title}</Text>
      {detail && <Text kind="metadata" tone="muted" center style={{marginTop: 6}}>{detail}</Text>}
      <View style={styles.picture}>{picture}</View>
      {children}
    </Screen>
  )
}

export function Card({children, style}: {children: ReactNode; style?: StyleProp<ViewStyle>}) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Fact({name, value}: {name: string; value: string}) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${name}: ${value}`}>
      <Text kind="metadata" tone="muted">{name}</Text>
      <Text kind="metadata" style={{flexShrink: 1, textAlign: 'right'}}>{value}</Text>
    </View>
  )
}

export function Row({icon, title, detail, end, endTone = 'cream', onPress, surface}: {
  icon: ArtName; title: string; detail?: string; end: string; endTone?: Tone; onPress: () => void; surface?: boolean
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail, end].filter(Boolean).join(', ')} onPress={onPress}
      style={({pressed}) => [styles.row, surface && styles.rowSurface, {opacity: pressed ? 0.7 : 1}]}>
      <View style={[styles.badge, {backgroundColor: surface ? color.obsidian : color.surface}]}>
        <Art name={icon} width={22} tint={color.copper}/>
      </View>
      <View style={{flex: 1}}>
        <Text numberOfLines={1}>{title}</Text>
        {detail && <Text kind="metadata" tone="muted" style={{fontSize: 13}}>{detail}</Text>}
      </View>
      <Text weight="semibold" tone={endTone}>{end}</Text>
    </Pressable>
  )
}

export function Notice({children}: {children: ReactNode}) {
  return (
    <View accessibilityRole="alert" style={styles.notice}>
      <Art name="ui/failed" width={20} tint={color.copper}/>
      <Text kind="metadata" announce style={{flex: 1}}>{children}</Text>
    </View>
  )
}

function useLoop(durationMs: number, run = true) {
  const still = useStill()
  const value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (still || !run) return value.setValue(0)
    const loop = Animated.loop(Animated.timing(value, {
      toValue: 1, duration: durationMs, easing: Easing.linear, useNativeDriver: native,
    }))
    loop.start()
    return () => loop.stop()
  }, [still, run, durationMs, value])
  return value
}

// The three creases part and clasp again. Progress never advances the payment.
const creases = [...art['motion/loading'].matchAll(/<path d="([^"]+)"/g)].map(match => match[1])
const directions = [[-14, -12], [9, -8], [14, 13]] as const

export function Spinner({size: width = 64, tint = color.copper}: {size?: number; tint?: string}) {
  const phase = useLoop(motionMs.spinner)
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading Airclasp"
      style={{width, height: width}}>
      {creases.map((d, i) => {
        const [x, y] = directions[i]
        const offset = i * 0.055
        const travel = (peak: number) => phase.interpolate({
          inputRange: [0, 0.04 + offset, 0.20 + offset, 0.33 + offset, 0.46 + offset, 0.64 + offset, 0.75 + offset, 1],
          outputRange: [0, 0, 0.56 * peak, peak, 0.72 * peak, -0.045 * peak, 0, 0],
        })
        return (
          <Animated.View key={i} style={[StyleSheet.absoluteFill, {
            opacity: travel(-0.28).interpolate({inputRange: [-1, 0, 1], outputRange: [0, 1, 1]}),
            transform: [{translateX: travel(x * width / 112)}, {translateY: travel(y * width / 112)}],
          }]}>
            <Svg width={width} height={width} viewBox="-6 -6 112 112"><Path d={d} fill={tint}/></Svg>
          </Animated.View>
        )
      })}
    </View>
  )
}

export function Opening({retry}: {retry?: () => void}) {
  return (
    <MotionSetting>
      <View style={{flex: 1, backgroundColor: color.obsidian, alignItems: 'center', justifyContent: 'center', gap: 38, padding: 30}}>
        {retry ? <>
          <Art name="brand/mark" width={86}/>
          <Text center announce>Couldn’t open this wallet. Unlock your phone and try again.</Text>
          <Button label="Try again" onPress={retry}/>
        </> : <Spinner size={104}/>}
      </View>
    </MotionSetting>
  )
}

// Separate the particle layer from the fist. Animate only on the armed event.
const grip = art['motion/grab']
const specks = grip.match(/<g transform="translate[^>]+><circle[^>]*\/><\/g>/g) ?? []
const hand = grip.replace(/<g transform="translate[^>]+><circle[^>]*\/><\/g>/g, '')
const dust = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">' + specks.join('') + '</svg>'
export function Grab() {
  const still = useStill()
  const t = useRef(new Animated.Value(still ? 1 : 0)).current
  useEffect(() => {
    if (still) { t.setValue(1); return }
    const gather = Animated.timing(t, {
      duration: motionMs.particles, toValue: 1, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    })
    gather.start()
    return () => gather.stop()
  }, [still, t])
  return (
    <View style={{width: 260, height: 260}}>
      <SvgXml xml={hand} width={260} height={260}/>
      <Animated.View style={[StyleSheet.absoluteFill, {
        opacity: t.interpolate({inputRange:[0, 0.55, 1], outputRange:[0, 1, 0.72]}),
        transform: [{scale: t.interpolate({inputRange:[0, 1], outputRange:[1.45, 0.86]})}],
      }]}>
        <SvgXml xml={dust} width={260} height={260}/>
      </Animated.View>
    </View>
  )
}

/** Rings that spread from the mark while the radio is really on. */
export function Rings({width = 260}: {width?: number}) {
  return (
    <View style={{width, height: width, alignItems: 'center', justifyContent: 'center'}}>
      {[0, 1, 2].map(ring => <Ring key={ring} width={width} offset={ring / 3}/>)}
      <Art name="brand/mark" width={width * 0.22}/>
    </View>
  )
}

function Ring({width, offset}: {width: number; offset: number}) {
  const still = useStill()
  const phase = useLoop(2400)
  const moved = Animated.modulo(Animated.add(phase, offset), 1)
  return (
    <Animated.View style={[StyleSheet.absoluteFill, {
      borderRadius: width, borderWidth: 1, borderColor: color.copper,
      opacity: still ? 0.35 : moved.interpolate({inputRange: [0, 1], outputRange: [0.8, 0]}),
      transform: [{scale: still ? 0.4 + offset * 0.9 : moved.interpolate({inputRange: [0, 1], outputRange: [0.25, 1]})}],
    }]}/>
  )
}

/** Draws attention once when a screen arrives. A plain fade under reduced motion. */
export function Arrive({children}: {children: ReactNode}) {
  const still = useStill()
  const value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(value, {
      toValue: 1, duration: still ? motionMs.reducedFade : motionMs.capsule, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    }).start()
  }, [still, value])
  return (
    <Animated.View style={{opacity: value, transform: still ? [] : [
      {scale: value.interpolate({inputRange: [0, 1], outputRange: [0.94, 1]})},
    ]}}>
      {children}
    </Animated.View>
  )
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'delete'] as const
const VALID = /^(0|[1-9]\d{0,5})?(\.\d{0,2})?$/

/** Typing rules for amounts: no leading zeros and at most two decimals. */
export const typeAmount = (amount: string, key: (typeof KEYS)[number]): string => {
  if (key === 'delete') return amount.slice(0, -1)
  const next = amount === '0' && key !== '.' ? key : amount + key
  return VALID.test(next) ? next : amount
}

export function Keypad({amount, onChange}: {amount: string; onChange: (amount: string) => void}) {
  return (
    <View style={styles.keypad}>
      {KEYS.map(key => (
        <Pressable key={key} accessibilityRole="button" onPress={() => onChange(typeAmount(amount, key))}
          accessibilityLabel={key === 'delete' ? 'Delete' : key === '.' ? 'Decimal point' : key}
          style={({pressed}) => [styles.key, {backgroundColor: pressed ? color.surface : 'transparent'}]}>
          {key === 'delete'
            ? <SvgXml width={28} height={28} xml={DELETE}/>
            : <Text kind="title" style={{fontSize: 26}}>{key}</Text>}
        </Pressable>
      ))}
    </View>
  )
}
const DELETE = `<svg viewBox="0 0 28 28"><path d="M9 6H24V22H9L3 14ZM13 11l6 6M19 11l-6 6" fill="none" stroke="${color.cream}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: color.obsidian},
  content: {flexGrow: 1, paddingHorizontal: 20, paddingBottom: 16},
  footer: {paddingHorizontal: 24, paddingTop: 8, gap: 8},
  header: {height: 56, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  side: {width: minTarget, marginLeft: -12},
  iconButton: {width: minTarget, height: minTarget, alignItems: 'center', justifyContent: 'center'},
  button: {minHeight: 54, borderRadius: radius.pill, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12},
  picture: {flexGrow: 1, minHeight: 290, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch'},
  card: {backgroundColor: color.surface, borderRadius: radius.card, padding: 20, alignSelf: 'stretch'},
  fact: {flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 9},
  row: {flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 64, paddingVertical: 8},
  rowSurface: {backgroundColor: color.surface, borderRadius: radius.row, paddingHorizontal: 16},
  badge: {width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center'},
  notice: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.copperSoft, borderRadius: radius.row, padding: 14, marginVertical: 12, alignSelf: 'stretch'},
  keypad: {flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'stretch', marginTop: 12},
  key: {width: '33.333%', height: 62, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row},
})
