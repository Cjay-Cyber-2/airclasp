import {useEffect, useMemo, useState, useSyncExternalStore} from 'react'
import {Pressable, ScrollView, View, useWindowDimensions} from 'react-native'
import {SafeAreaInsetsContext} from 'react-native-safe-area-context'
import {PhoneApp} from '../app/app.tsx'
import deployment from '../deployment.json'
import {plain, type ScannerProps} from '../screens/context.ts'
import {MotionSetting} from '../ui/motion.tsx'
import {Art, Button, Notice, Opening, Text} from '../ui/parts.tsx'
import {color, minTarget, radius} from '../ui/theme.ts'
import {changeHand, DEMO_PIN, forgetBoth, makePhones, setUpBoth, usesOwnHand, type DemoPhone} from './browser-phone.ts'
import {CameraHand} from './camera-hand.tsx'
import {OWNER, STRANGER} from './drawn-frames.ts'
import {DrawnHand} from './hands.tsx'

const HANDS = {owner: 'Drawn hand', stranger: 'A stranger’s hand', camera: 'My camera'} as const
type HandChoice = keyof typeof HANDS
const SCANNERS = {
  owner: (props: ScannerProps) => props.live && <DrawnHand person={OWNER} {...props}/>,
  stranger: (props: ScannerProps) => props.live && <DrawnHand person={STRANGER} {...props}/>,
  camera: CameraHand,
}
const NO_INSETS = {top: 0, bottom: 0, left: 0, right: 0}
const openLink = (url: string) => void window.open(url, '_blank', 'noopener')

/** Two phones side by side, for trying the whole payment on one computer. */
export function Demo() {
  const phones = useMemo(() => makePhones(deployment), [])
  const [loaded, setLoaded] = useState(false)
  const [hand, setHand] = useState<HandChoice>(() => usesOwnHand() ? 'camera' : 'owner')
  /** Goes up when Cjay's phone changes whose palm it knows, so that phone starts again from Home. */
  const [taught, setTaught] = useState(0)
  const [shown, setShown] = useState(0)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const {width} = useWindowDimensions()
  const narrow = width < 860
  useEffect(() => { void Promise.all(phones.map(({phone}) => phone.load())).then(() => setLoaded(true), () => setError("Could not open demo")) }, [phones])
  const wallets = phones.map(({phone}) => phone.wallet)
  const accounts = useSyncExternalStore(
    change => { const stops = wallets.map(wallet => wallet.subscribe(change)); return () => stops.forEach(stop => stop()) },
    () => wallets.filter(wallet => wallet.state.account).length)
  if (!loaded) return <Opening retry={error ? () => window.location.reload() : undefined}/>

  const setUp = () => {
    for (const {platform} of phones) platform.setOnline(true)
    setError(null)
    setUpBoth(phones, setProgress).catch((reason: unknown) => setError(plain(reason))).finally(() => setProgress(null))
  }
  const pickHand = (next: HandChoice) => {
    setHand(next)
    // A stranger's hand is there to be refused, so it never changes the palm the phone knows.
    if (next === 'stranger' || (next === 'camera') === usesOwnHand()) return
    void changeHand(phones[0].phone, next === 'camera').then(() => setTaught(count => count + 1))
  }
  return (
    <MotionSetting>
      <ScrollView style={{flex: 1, backgroundColor: '#352B2A'}} contentContainerStyle={{alignItems: 'center', padding: narrow ? 12 : 28, gap: 20}}>
        <View style={{width: '100%', maxWidth: 780, gap: 12}}>
          <Art name="brand/airclasp-on-dark" width={150} height={30} label="Airclasp"/>
          <Text>Close your hand over your phone, open it over someone else’s, and pay them with no internet on either phone.</Text>
          <Text kind="metadata" tone="muted">
            Two phones on one page. The Stellar test network, the contract and the settlements are real. The radio between these two phones is simulated, and the money has no value.
          </Text>
          {(accounts < 2 || progress || error) && <Button label={progress ?? 'Set up both phones'} busy={!!progress} onPress={setUp}/>}
          {error && <Notice>{error}</Notice>}
          <Choice label="Whose hand is used" options={HANDS} value={hand} onChange={pickHand}/>
          {hand === 'camera' && <Text kind="metadata" tone="muted">
            Your own hand works like it does in the app. Press Send on Cjay’s phone and it learns your palm first, with three quick looks. Allow the camera when your browser asks. The picture never leaves this page.
          </Text>}
          {narrow && <Choice label="Phone" options={{0: phones[0].title, 1: phones[1].title}} value={String(shown) as '0' | '1'}
            onChange={next => setShown(Number(next))}/>}
        </View>
        <View style={{flexDirection: 'row', gap: 32, justifyContent: 'center', alignSelf: 'stretch'}}>
          {phones.map((entry, index) => (
            <View key={entry.title} style={narrow && index !== shown ? {display: 'none'} : {width: narrow ? '100%' : 372, maxWidth: 420}}>
              <DemoPhoneFrame key={index === 0 ? taught : 'payee'} {...entry} hand={hand} preparing={!!progress}/>
            </View>
          ))}
        </View>
        <View style={{width: '100%', maxWidth: 780, gap: 6}}>
          <Text kind="action">Try this</Text>
          <Text kind="metadata" tone="muted">1. Turn the internet off on both phones.</Text>
          <Text kind="metadata" tone="muted">2. On Ada’s phone press Receive, type 15, press Ask for it. On Cjay’s phone press Send, type 15, press Find them, and pick Ada.</Text>
          <Text kind="metadata" tone="muted">3. Type the PIN {DEMO_PIN}, close the hand on Cjay’s phone, then open it on Ada’s phone.</Text>
          <Text kind="metadata" tone="muted">4. Turn Ada’s internet back on and watch the payment settle on Stellar.</Text>
          <Text kind="metadata" tone="muted">Then try paying with a stranger’s hand, or more than Cjay set aside. To use your own Freighter, press Start over, then Get started on a phone.</Text>
          <Button kind="plain" label="Fund a phone with Freighter" onPress={() => window.open('/#fund', '_blank', 'noopener')}/>
          <StartOver/>
        </View>
      </ScrollView>
    </MotionSetting>
  )
}

function DemoPhoneFrame({platform, phone, title, hand, preparing}: DemoPhone & {hand: HandChoice; preparing: boolean}) {
  const online = useSyncExternalStore(platform.onOnline, platform.online)
  return (
    <View style={{gap: 10}}>
      <Pressable disabled={preparing} accessibilityRole="switch" accessibilityState={{checked: online, disabled: preparing}} accessibilityLabel={`${title} internet`}
        onPress={() => platform.setOnline(!online)}
        style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: minTarget, paddingHorizontal: 8}}>
        <Text weight="semibold">{title}</Text>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
          <Text kind="metadata" tone={online ? 'cream' : 'copper'}>{online ? 'Internet on' : 'Internet off'}</Text>
          <View style={{width: 46, height: 28, borderRadius: 14, padding: 3, alignItems: online ? 'flex-end' : 'flex-start', backgroundColor: online ? color.copper : color.surface}}>
            <View style={{width: 22, height: 22, borderRadius: 11, backgroundColor: color.cream}}/>
          </View>
        </View>
      </Pressable>
      <View role="region" aria-label={title} style={{height: 760, borderRadius: 44, overflow: 'hidden', backgroundColor: color.obsidian}}>
        <SafeAreaInsetsContext.Provider value={NO_INSETS}>
          <PhoneApp phone={phone} Scanner={SCANNERS[hand]} openLink={openLink}/>
        </SafeAreaInsetsContext.Provider>
      </View>
    </View>
  )
}

function Choice<T extends string>({label, options, value, onChange}: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void
}) {
  return (
    <View role="radiogroup" aria-label={label} style={{flexDirection: 'row', backgroundColor: color.surface, borderRadius: radius.pill, padding: 4}}>
      {(Object.keys(options) as T[]).map(key => (
        <Pressable key={key} role="radio" aria-checked={key === value} aria-label={options[key]} onPress={() => onChange(key)}
          style={{flex: 1, minHeight: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, backgroundColor: key === value ? color.copper : 'transparent'}}>
          <Text kind="metadata" weight="semibold" center tone={key === value ? 'obsidian' : 'cream'}>{options[key]}</Text>
        </Pressable>
      ))}
    </View>
  )
}

function StartOver() {
  const [sure, setSure] = useState(false)
  return <Button kind="plain" label={sure ? 'Press again to forget both phones' : 'Start over with new phones'}
    onPress={() => { if (sure) { forgetBoth(); location.reload() } else setSure(true) }}/>
}
