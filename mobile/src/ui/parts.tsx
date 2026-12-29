import {useEffect, useState, useSyncExternalStore, type ReactNode} from 'react'
import {
  Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text as NativeText, TextInput, View,
  type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import {SvgXml} from 'react-native-svg'
import {walletWait} from '../app/wallet-wait.ts'
import {art} from './art.ts'
import {Arrive, Creases, Spinner, type Mood} from './motion.tsx'
import {PhoneBars} from './phone-bars.tsx'
import {color, font, minTarget, radius, size} from './theme.ts'

export type ArtName = keyof typeof art
export type Tone = 'cream' | 'copper' | 'muted' | 'obsidian' | 'good'
type TextProps = {
  children: ReactNode
  kind?: 'balance' | 'hero' | 'title' | 'heading' | 'action' | 'body' | 'metadata'
  tone?: Tone
  weight?: keyof typeof font
  center?: boolean
  announce?: boolean
  style?: StyleProp<TextStyle>
  numberOfLines?: number
}
const LINE = {balance: 1.1, hero: 1.04, title: 1.15, heading: 1.25, action: 1.35, body: 1.45, metadata: 1.45}
const SPACING = {balance: -2, hero: -1.4, title: -0.7, heading: -0.3, action: 0, body: 0, metadata: 0}

export function Text({children, kind = 'body', tone = 'cream', weight, center, announce, style, numberOfLines}: TextProps) {
  const big = kind === 'balance' || kind === 'hero' || kind === 'title' || kind === 'heading'
  return (
    <NativeText
      adjustsFontSizeToFit={kind === 'balance'} numberOfLines={numberOfLines} maxFontSizeMultiplier={big ? 1.2 : 1.6}
      accessibilityRole={kind === 'title' || kind === 'hero' ? 'header' : undefined}
      accessibilityLiveRegion={announce ? 'polite' : undefined}
      style={[{
        color: color[tone], fontFamily: font[weight ?? (big ? 'display' : 'medium')], fontSize: size[kind],
        lineHeight: Math.round(size[kind] * LINE[kind]), letterSpacing: SPACING[kind],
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

const BUTTONS = {
  primary: {back: color.copper, tone: 'obsidian'}, light: {back: color.cream, tone: 'obsidian'},
  dark: {back: color.obsidian, tone: 'cream'}, quiet: {back: color.raised, tone: 'cream'},
  plain: {back: 'transparent', tone: 'cream'}, ink: {back: 'transparent', tone: 'obsidian'},
} as const

export function Button({label, onPress, kind = 'primary', icon, busy, disabled, small, style}: {
  label: string; onPress: () => void; kind?: keyof typeof BUTTONS; icon?: ArtName
  busy?: boolean; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle>
}) {
  const {back, tone} = BUTTONS[kind]
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled: !!off, busy: !!busy}}
      disabled={off} onPress={onPress} hitSlop={small ? 4 : 0}
      style={({pressed}) => [styles.button, small && styles.small, {
        backgroundColor: back, opacity: disabled ? 0.35 : pressed ? 0.85 : 1, transform: [{scale: pressed ? 0.975 : 1}],
      }, style]}>
      {busy ? <Creases size={small ? 16 : 22} tint={color[tone]}/> : icon && <Art name={icon} width={small ? 18 : 22} tint={color[tone]}/>}
      <Text kind={small ? 'metadata' : 'action'} tone={tone} weight="semibold" numberOfLines={1}>{label}</Text>
    </Pressable>
  )
}

export function IconButton({name, label, onPress, tint = color.cream, back = color.surface}: {
  name: ArtName; label: string; onPress: () => void; tint?: string; back?: string
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={({pressed}) => [styles.iconButton, {backgroundColor: back, opacity: pressed ? 0.6 : 1}]}>
      <Art name={name} width={22} tint={tint}/>
    </Pressable>
  )
}

/** Tab pages show a large title. Pages opened from them show a way back as well. */
export function Header({title, onBack, right}: {title?: string; onBack?: () => void; right?: ReactNode}) {
  return (
    <View style={styles.header}>
      {onBack && <IconButton name="ui/back" label="Back" onPress={onBack}/>}
      {title && <Text kind={onBack ? 'heading' : 'title'} style={{flex: 1}} numberOfLines={1}>{title}</Text>}
      {!title && <View style={{flex: 1}}/>}
      {right}
    </View>
  )
}

/** `tab` pages sit above the tab bar, which already keeps clear of the bottom edge. */
export function Screen({header, children, footer, center, tab, back = color.obsidian, refresh}: {
  header?: ReactNode; children: ReactNode; footer?: ReactNode; center?: boolean; tab?: boolean; back?: string
  /** Pull down to run this. */
  refresh?: {busy: boolean; now(): void}
}) {
  const inset = useSafeAreaInsets()
  const [pulled, setPulled] = useState(false)
  useEffect(() => { if (pulled && !refresh?.busy) setPulled(false) }, [refresh?.busy])
  return (
    <View style={{flex: 1, backgroundColor: back, paddingTop: inset.top + 10, paddingBottom: tab ? 0 : inset.bottom + 20}}>
      {back !== color.obsidian && <PhoneBars icons="dark"/>}
      {header}
      <ScrollView style={{flex: 1}} contentContainerStyle={[styles.content, center && {alignItems: 'center'}]}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        refreshControl={refresh && <RefreshControl refreshing={pulled && refresh.busy} tintColor={color.copper} colors={[color.copper]}
          progressBackgroundColor={color.surface} onRefresh={() => { setPulled(true); refresh.now() }}/>}>
        {children}
      </ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  )
}

/**
 * One moment of a payment, filling the whole phone, with the mark telling how it goes.
 * Copper is kept for money in the hand and money handed over, cream for money that has settled.
 */
export function Moment({title, detail, amount, mood = 'loop', bold, children, footer}: {
  title: string; detail?: string; amount?: string; mood?: Mood; bold?: boolean | 'cream'; children?: ReactNode; footer?: ReactNode
}) {
  const tone: Tone = bold ? 'obsidian' : 'cream'
  const asked = useSyncExternalStore(walletWait.subscribe, walletWait.get, walletWait.get)
  const wait = mood === 'loop' && !bold ? asked : null
  return (
    <Screen back={bold === 'cream' ? color.cream : bold ? color.copper : color.obsidian} footer={wait ? (
      <View style={{gap: 10}}>
        {wait.again && <Button label="Open my wallet again" onPress={wait.again}/>}
        <Button kind="quiet" label="Cancel" onPress={wait.cancel}/>
      </View>
    ) : footer}>
      <View style={{flexGrow: 1, minHeight: 240, justifyContent: 'center', alignItems: 'center', paddingVertical: 24}}>
        <Creases size={mood === 'loop' ? 132 : 164} mood={mood} label={mood === 'loop' ? title : undefined}
          tint={bold ? color.obsidian : mood === 'apart' ? color.muted : color.copper}/>
      </View>
      <Arrive>
        {amount && <Text kind="balance" tone={tone} numberOfLines={1}>{amount}<Text kind="heading" tone={tone}> USDC</Text></Text>}
        <Text kind={amount ? 'heading' : 'title'} tone={tone} announce style={{marginTop: 6}}>{title}</Text>
        {(wait?.detail ?? detail) && <Text tone={bold ? 'obsidian' : 'muted'} style={{marginTop: 8}}>{wait?.detail ?? detail}</Text>}
        {children}
      </Arrive>
      <View style={{height: 12}}/>
    </Screen>
  )
}

export function Card({children, style}: {children: ReactNode; style?: StyleProp<ViewStyle>}) {
  return <View style={[styles.card, style]}>{children}</View>
}

/** A named group of rows, as on the settings page. */
export function Group({title, children}: {title?: string; children: ReactNode}) {
  return (
    <View style={{marginTop: 24}}>
      {title && <Text kind="metadata" tone="muted" weight="semibold" style={{marginBottom: 8, marginLeft: 4}}>{title}</Text>}
      <View style={styles.group}>{children}</View>
    </View>
  )
}

export function Fact({name, value, tone}: {name: string; value: string; tone?: Tone}) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${name}: ${value}`}>
      <Text kind="metadata" tone="muted">{name}</Text>
      <Text kind="metadata" tone={tone} weight="semibold" style={{flexShrink: 1, textAlign: 'right'}}>{value}</Text>
    </View>
  )
}

export function Badge({icon, picture, tint = color.copper, back = color.copperSoft, size: width = 44}: {
  icon?: ArtName; picture?: number; tint?: string; back?: string; size?: number
}) {
  return (
    <View style={{width, height: width, borderRadius: width * 0.36, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: back}}>
      {picture ? <Image source={picture} style={{width, height: width}} accessible={false}/> : icon && <Art name={icon} width={width / 2} tint={tint}/>}
    </View>
  )
}

/** A person's first letter, for someone we only know by name. */
export function Face({name, size: width = 44, bold}: {name: string; size?: number; bold?: boolean}) {
  return (
    <View accessible={false} style={{width, height: width, borderRadius: width / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bold ? color.copper : color.raised}}>
      <Text kind="heading" tone={bold ? 'obsidian' : 'cream'} style={{fontSize: width * 0.42, lineHeight: width * 0.54}}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  )
}

export function Row({left, title, detail, end, endDetail, endTone = 'cream', onPress, chevron}: {
  left?: ReactNode; title: string; detail?: string; end?: string; endDetail?: string; endTone?: Tone
  onPress?: () => void; chevron?: boolean
}) {
  const body = (
    <>
      {left}
      <View style={{flex: 1}}>
        <Text weight="semibold" numberOfLines={2}>{title}</Text>
        {detail && <Text kind="metadata" tone="muted">{detail}</Text>}
      </View>
      {(end || endDetail) && <View style={{alignItems: 'flex-end', maxWidth: '48%'}}>
        {end && <Text weight="semibold" tone={endTone} numberOfLines={1}>{end}</Text>}
        {endDetail && <Text kind="metadata" tone="muted">{endDetail}</Text>}
      </View>}
      {chevron && <View style={{transform: [{scaleX: -1}]}}><Art name="ui/back" width={18} tint={color.muted}/></View>}
    </>
  )
  if (!onPress) return <View style={styles.row}>{body}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, detail, end, endDetail].filter(Boolean).join(', ')} onPress={onPress}
      style={({pressed}) => [styles.row, {backgroundColor: pressed ? color.raised : 'transparent'}]}>
      {body}
    </Pressable>
  )
}

export function Notice({children, calm}: {children: ReactNode; calm?: boolean}) {
  return (
    <View accessibilityRole="alert" style={[styles.notice, calm && {backgroundColor: color.surface}]}>
      <Art name={calm ? 'ui/pending' : 'ui/failed'} width={20} tint={calm ? color.muted : color.copper}/>
      <Text kind="metadata" announce style={{flex: 1}}>{children}</Text>
    </View>
  )
}

export function Input({value, onChange, placeholder, label, onDone, autoFocus, maxLength}: {
  value: string; onChange: (value: string) => void; placeholder: string; label: string
  onDone?: () => void; autoFocus?: boolean; maxLength?: number
}) {
  const [focus, setFocus] = useState(false)
  return (
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel={label} maxLength={maxLength}
      placeholderTextColor={color.muted} autoFocus={autoFocus} autoCorrect={false} onSubmitEditing={onDone}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} selectionColor={color.copper}
      style={[styles.input, {borderColor: focus ? color.copper : color.line}, Platform.OS === 'web' && {outlineStyle: 'none'} as object]}/>
  )
}

export function Opening({retry}: {retry?: () => void}) {
  return (
    <View style={{flex: 1, backgroundColor: color.obsidian, alignItems: 'center', justifyContent: 'center', gap: 32, padding: 30}}>
      {retry ? <>
        <Creases size={96} mood="apart"/>
        <Text center announce>Couldn’t open Airclasp. Unlock your phone and try again.</Text>
        <Button label="Try again" onPress={retry}/>
      </> : <Spinner size={104}/>}
    </View>
  )
}

const styles = StyleSheet.create({
  content: {flexGrow: 1, paddingHorizontal: 20, paddingBottom: 24},
  footer: {paddingHorizontal: 20, paddingTop: 8, gap: 10},
  header: {minHeight: 56, paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 14},
  iconButton: {width: minTarget, height: minTarget, borderRadius: minTarget / 2, alignItems: 'center', justifyContent: 'center'},
  button: {minHeight: 58, borderRadius: radius.pill, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10},
  small: {minHeight: 42, paddingHorizontal: 16, gap: 7},
  card: {backgroundColor: color.surface, borderRadius: radius.card, padding: 20, alignSelf: 'stretch'},
  group: {backgroundColor: color.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 6},
  fact: {flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8},
  row: {flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, paddingVertical: 10, paddingHorizontal: 16},
  notice: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.copperSoft, borderRadius: radius.row, padding: 16, marginTop: 14, alignSelf: 'stretch'},
  input: {backgroundColor: color.surface, color: color.cream, fontFamily: font.medium, fontSize: size.heading, borderRadius: radius.row, borderWidth: 1.5, paddingHorizontal: 20, height: 64, marginTop: 24},
})
