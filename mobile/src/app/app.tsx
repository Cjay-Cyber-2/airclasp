import {useCallback, useEffect, useMemo, useRef, useState, type ComponentType} from 'react'
import {BackHandler, View} from 'react-native'
import {AppProvider, useOnline, useTask, useWallet, type Route, type ScannerProps} from '../screens/context.ts'
import {Profile} from '../screens/profile.tsx'
import {History, Home} from '../screens/home.tsx'
import {Receipt} from '../screens/receipt.tsx'
import {Receive} from '../screens/receive.tsx'
import {Fund, Reserve} from '../screens/reserve.tsx'
import {Send} from '../screens/send.tsx'
import {Enroll, Setup} from '../screens/setup.tsx'
import {feel} from '../ui/haptics.ts'
import {MotionSetting} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import type {Phone} from './phone.ts'

/** The whole app for one phone. `phone.load()` must have finished. */
export function PhoneApp({phone, Scanner, openLink}: {
  phone: Phone; Scanner: ComponentType<ScannerProps>; openLink: (url: string) => void
}) {
  const [route, setRoute] = useState<Route>({name: 'home'})
  const app = useMemo(() => ({phone, Scanner, openLink, go: setRoute}), [phone, Scanner, openLink])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.name === 'home') return false
      setRoute({name: 'home'})
      return true
    })
    return () => listener.remove()
  }, [route])
  return (
    <AppProvider value={app}>
      <MotionSetting>
        <View style={{flex: 1, backgroundColor: color.obsidian}}><Pages route={route} go={setRoute} phone={phone}/></View>
      </MotionSetting>
    </AppProvider>
  )
}

function Pages({route, go, phone}: {route: Route; go: (route: Route) => void; phone: Phone}) {
  const wallet = useWallet()
  const sync = useAutoSync(phone, wallet.account !== null)
  useSettlementFeel()
  if (!wallet.account) return <Setup/>
  switch (route.name) {
    case 'home': return <Home syncing={sync.busy} syncError={sync.error} onSync={sync.now}/>
    case 'profile': return <Profile/>
    case 'history': return <History/>
    case 'reserve': return <Reserve/>
    case 'fund': return <Fund/>
    case 'enroll': return <Enroll onDone={() => go({name: 'send'})} onCancel={() => go({name: 'home'})}/>
    case 'send': return <Send/>
    case 'receive': return <Receive/>
    case 'receipt': return <Receipt direction={route.direction} id={route.id}/>
  }
}

/** Syncs when the app opens, when the internet comes back, and after a payment arrives. */
function useAutoSync(phone: Phone, ready: boolean) {
  const online = useOnline()
  const {incoming, outgoing} = useWallet()
  const {busy, error, run} = useTask()
  const pending = incoming.filter(payment => payment.status === 'pending').length +
    outgoing.filter(payment => !payment.settled && payment.delivery === 'delivered').length
  const latest = useRef(run)
  latest.current = run
  const now = useCallback(() => void latest.current(() => phone.sync()), [phone])
  const prior = useRef(0)
  useEffect(() => {
    const count = ready && online ? pending + 1 : 0
    if (count > prior.current) now()
    prior.current = count
  }, [ready, online, pending, now])
  return {busy, error, now}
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
