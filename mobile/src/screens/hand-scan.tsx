import {useEffect, useState, type ReactNode} from 'react'
import {StyleSheet, View} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import type {PalmCode} from '../core/palm.ts'
import type {Hint, ScanMode} from '../core/scan.ts'
import {HandSign} from '../ui/hand.tsx'
import {feel} from '../ui/haptics.ts'
import {Button, IconButton, Text} from '../ui/parts.tsx'
import {PhoneBars} from '../ui/phone-bars.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp, useScreen, type ScannerProps} from './context.ts'
import {hints, scanTitles} from './words.ts'

const PROBLEMS = {
  denied: 'Airclasp needs the camera to see your palm. Allow it in settings, then try again.',
  missing: 'No camera was found here.',
  busy: 'Another app is using the camera. Close it, then try again.',
  failed: 'The palm reader could not start. Please try again.',
}
const POSES: Partial<Record<Hint, 'fist' | 'closing' | 'opening'>> = {
  'close-hand': 'closing', 'show-fist': 'fist', 'open-hand': 'opening',
}
/** Kept while the app is open, so someone who prefers the back camera chooses it once. */
let favourite: ScannerProps['facing'] = 'user'

/**
 * The camera step. It finishes only when the scanner reports a complete gesture. While `instead`
 * is given, that screen shows and the reader loads out of sight, so the camera opens at once later.
 */
export function HandScan({mode, detail, instead, onPalms, onCancel}: {
  mode: ScanMode; detail: string; instead?: ReactNode; onPalms: (palms: PalmCode[], simulated: boolean) => void; onCancel: () => void
}) {
  const live = !instead
  const {Scanner} = useApp()
  const inset = useSafeAreaInsets()
  const [hint, setHint] = useState<{hint: Hint; captured: number} | null>(null)
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [facing, setFacing] = useState(favourite)
  const text = problem ? PROBLEMS[problem] : hint ? hints[hint.hint] : 'Starting the camera'
  const captured = hint?.captured ?? 0
  const act = hint?.hint === 'close-hand' || hint?.hint === 'open-hand'
  // In a dark room the screen itself is a lamp, so everything around the picture turns bright.
  // It stays that way until the scan ends, also when the hand has to be shown again.
  const [lit, setLit] = useState(false)
  const dark = live && lit && !problem
  useScreen(live, dark)
  useEffect(() => { if (!live) setHint(null) }, [live])
  useEffect(() => { if (hint?.hint === 'close-hand') feel('grabArmed') }, [hint?.hint])

  const again = (camera = facing) => {
    favourite = camera
    setFacing(camera)
    setProblem(null)
    setHint(null)
    setLit(false)
    setAttempt(attempt + 1)
  }
  const reader = (
    <View importantForAccessibility={live ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!live} aria-hidden={!live}
      style={{flex: 1, backgroundColor: dark ? '#FFFFFF' : color.obsidian, paddingTop: inset.top + 10, paddingBottom: inset.bottom + 12, paddingHorizontal: 12}}>
      {dark && <PhoneBars icons="dark"/>}
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 12}}>
        <View style={{flex: 1}}>
          <Text kind="heading" tone={dark ? 'obsidian' : 'cream'}>{scanTitles[mode]}</Text>
          <Text kind="metadata" tone={dark ? 'obsidian' : 'muted'} numberOfLines={1}>{detail}</Text>
        </View>
        <IconButton name="ui/flip" label="Use the other camera" onPress={() => again(facing === 'user' ? 'environment' : 'user')}/>
      </View>
      <View style={{flex: 1, marginHorizontal: dark ? '16%' : 0, marginVertical: dark ? 28 : 0, borderRadius: radius.card, overflow: 'hidden', backgroundColor: color.surface}}>
        {!problem && <Scanner key={`${attempt}${facing}`} mode={mode} facing={facing} live={live} onPalms={onPalms} onError={setProblem}
          onLight={() => setLit(true)}
          onHint={(next, count) => setHint({hint: next, captured: count})}/>}
      </View>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 104, marginTop: 10, padding: 10, paddingRight: 16, borderRadius: radius.card, backgroundColor: act ? color.copper : dark ? '#FFFFFF' : color.surface}}>
        {!problem && <HandSign pose={(hint && POSES[hint.hint]) ?? (mode === 'release' && !hint ? 'fist' : 'open')} size={84}
          tint={act ? 'cream' : 'copper'}/>}
        <View style={{flex: 1, gap: 10}}>
          <Text kind="heading" announce tone={act || dark ? 'obsidian' : 'cream'} style={problem ? {fontSize: 17} : undefined}>{text}</Text>
          {dark && <Text kind="metadata" tone="obsidian">It’s dark, so your screen is lighting your hand.</Text>}
          {mode === 'enroll' && !problem && (
            <View accessible accessibilityLabel={`${captured} of 3 looks done`} style={{flexDirection: 'row', gap: 6}}>
              {[0, 1, 2].map(i => <View key={i} style={{flex: 1, height: 6, borderRadius: 3, backgroundColor: i < captured ? color.copper : dark ? '#D9D2CC' : color.raised}}/>)}
            </View>
          )}
        </View>
      </View>
      <View style={{flexDirection: 'row', gap: 10, marginTop: 10}}>
        <Button label="Cancel" kind="quiet" style={{flex: 1}} onPress={onCancel}/>
        {problem && <Button label="Try again" style={{flex: 1}} onPress={() => again()}/>}
      </View>
    </View>
  )
  return <View style={{flex: 1}}>{reader}{instead && <View style={[StyleSheet.absoluteFill, {backgroundColor: color.obsidian}]}>{instead}</View>}</View>
}
