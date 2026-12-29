import {useCallback, useEffect, useMemo, useRef, useState, type ComponentType} from 'react'
import {BackHandler, Pressable, View} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import {Activity} from '../screens/activity.tsx'
import {AppProvider, SyncProvider, useOnline, useTask, useWallet, type Route, type ScannerProps, type SyncState, type Tab} from '../screens/context.ts'
import {Home} from '../screens/home.tsx'
import {Fund, Reserve, SendOnline, TopUp} from '../screens/money.tsx'
import {ChangePin} from '../screens/pin.tsx'
import {Receipt} from '../screens/receipt.tsx'
import {Receive} from '../screens/receive.tsx'
import {Send} from '../screens/send.tsx'
import {HowItWorks, Settings} from '../screens/settings.tsx'
import {Enroll, Setup} from '../screens/setup.tsx'
import {ConnectWallet, WalletPage} from '../screens/wallet.tsx'
import {feel} from '../ui/haptics.ts'
import {Arrive, MotionSetting} from '../ui/motion.tsx'
import {Art, Text, type ArtName} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import type {Phone} from './phone.ts'

const TABS: [Tab, string, ArtName][] = [
  ['home', 'Home', 'ui/home'], ['activity', 'Activity', 'ui/history'], ['wallet', 'Wallet', 'ui/wallet'], ['settings', 'Settings', 'ui/settings'],
]
const isTab = (route: Route): route is {name: Tab} => TABS.some(([name]) => name === route.name)
const HOME: Route[] = [{name: 'home'}]

/** The whole app for one phone. `phone.load()` must have finished. */
export function PhoneApp({phone, Scanner, openLink}: {
  phone: Phone; Scanner: ComponentType<ScannerProps>; openLink: (url: string) => void
}) {
  const [stack, setStack] = useState(HOME)
  const app = useMemo(() => ({
    phone, Scanner, openLink,
    go: (route: Route) => setStack(now => isTab(route) ? [route] : [...now, route]),
    back: () => setStack(now => now.length > 1 ? now.slice(0, -1) : HOME),
  }), [phone, Scanner, openLink])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length === 1 && stack[0].name === 'home') return false
      app.back()
      return true
    })
    return () => listener.remove()
  }, [stack, app])
  return (
    <AppProvider value={app}>
      <MotionSetting>
        <View style={{flex: 1, backgroundColor: color.obsidian}}><Pages stack={stack} setStack={setStack} phone={phone}/></View>
      </MotionSetting>
    </AppProvider>
  )
}

function Pages({stack, setStack, phone}: {stack: Route[]; setStack: (change: (now: Route[]) => Route[]) => void; phone: Phone}) {
  const {account} = useWallet()
  const [settingUp, setSettingUp] = useState(false)
  const ready = account !== null && phone.hasPin && !settingUp
  const sync = useAutoSync(phone, ready)
  useSettlementFeel()
  if (!ready) return <Setup onStart={() => setSettingUp(true)} onDone={() => setSettingUp(false)}/>
  const route = stack[stack.length - 1]
  return (
    <SyncProvider value={sync}>
      <Arrive key={`${stack.length}${route.name}`} from={isTab(route) ? 0 : 14} fill>
        <Page route={route} leave={next => setStack(now => next ? [...now.slice(0, -1), next] : now.slice(0, -1))}/>
      </Arrive>
      {isTab(route) && <TabBar now={route.name} onPick={name => setStack(() => [{name}])}/>}
    </SyncProvider>
  )
}

function TabBar({now, onPick}: {now: Tab; onPick: (tab: Tab) => void}) {
  const inset = useSafeAreaInsets()
  return (
    <View accessibilityRole="tablist" style={{flexDirection: 'row', paddingHorizontal: 12, paddingTop: 8, paddingBottom: inset.bottom + 10, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.obsidian}}>
      {TABS.map(([name, label, icon]) => (
        <Pressable key={name} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected: name === now}}
          onPress={() => onPick(name)} style={{flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 4}}>
          <View style={{width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: name === now ? color.copper : color.obsidian}}>
            <Art name={icon} width={22} tint={name === now ? color.obsidian : color.muted}/>
          </View>
          <Text kind="metadata" weight="semibold" tone={name === now ? 'cream' : 'muted'} style={{fontSize: 12, lineHeight: 15}}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

function Page({route, leave}: {route: Route; leave: (next?: Route) => void}) {
  switch (route.name) {
    case 'home': return <Home/>
    case 'activity': return <Activity/>
    case 'wallet': return <WalletPage/>
    case 'settings': return <Settings/>
    case 'reserve': return <Reserve/>
    case 'fund': return <Fund/>
    case 'topup': return <TopUp/>
    case 'send-online': return <SendOnline/>
    case 'connect': return <ConnectWallet onBack={() => leave()} onDone={() => leave()}/>
    case 'pin': return <ChangePin/>
    case 'how': return <HowItWorks/>
    case 'enroll': return <Enroll onDone={() => leave(route.then && {name: route.then})} onCancel={() => leave()}/>
    case 'send': return <Send/>
    case 'receive': return <Receive/>
    case 'receipt': return <Receipt direction={route.direction} id={route.id}/>
  }
}

const CHECK_AGAIN_MS = 20_000
const SETTLING_MS = 4_000

/** Keeps the phone up to date by itself while it has internet, and more often while a payment is settling. */
function useAutoSync(phone: Phone, ready: boolean): SyncState {
  const online = useOnline()
  const {incoming, outgoing} = useWallet()
  const {busy, error, run} = useTask()
  const pending = incoming.filter(payment => payment.status === 'pending').length + outgoing.filter(payment => !payment.settled).length
  const latest = useRef(run)
  latest.current = run
  const now = useCallback(() => void latest.current(() => phone.sync()), [phone])
  const prior = useRef(0)
  useEffect(() => {
    const count = ready && online ? pending + 1 : 0
    if (count > prior.current) now()
    prior.current = count
    if (!count) return
    const timer = setInterval(now, count > 1 ? SETTLING_MS : CHECK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [ready, online, pending, now])
  return useMemo(() => ({busy, error, now}), [busy, error, now])
}

function useSettlementFeel() {
  const {incoming} = useWallet()
  const seen = useRef(new Map(incoming.map(payment => [payment.paymentId, payment.status])))
  useEffect(() => {
    for (const {paymentId, status} of incoming) {
      const before = seen.current.get(paymentId)
      seen.current.set(paymentId, status)
      if (before === 'pending' && status === 'settled') feel('ledgerConfirmed')
      if (before === 'pending' && status !== 'pending' && status !== 'settled') feel('settlementFailed')
    }
  }, [incoming])
}
