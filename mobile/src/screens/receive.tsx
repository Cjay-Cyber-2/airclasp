import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {View} from 'react-native'
import type {PayeeSession, PayeeState} from '../core/protocol.ts'
import {MAX_SNAPSHOT_AGE_MS} from '../core/wallet.ts'
import {feel} from '../ui/haptics.ts'
import {Arrive, Art, Button, Header, Moment, Notice, Rings, Screen, Spinner, Text} from '../ui/parts.tsx'
import {plain, useApp, useNow, useWallet} from './context.ts'
import {HandScan} from './hand-scan.tsx'
import {AmountEntry, readAmount, tidy} from './reserve.tsx'
import {pretty} from './send.tsx'

export function Receive() {
  const {go} = useApp()
  const {syncedAtMs} = useWallet()
  const now = useNow()
  const [typed, setTyped] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  if (amount) return <Listen amount={amount} onBack={() => setAmount(null)}/>
  const stale = syncedAtMs === null || now - syncedAtMs > MAX_SNAPSHOT_AGE_MS
  return (
    <AmountEntry title="Receive nearby" amount={typed} onChange={setTyped} onBack={() => go({name: 'home'})}
      detail="Offline receipts can fail to settle. Only accept if you trust the payer." error={stale ? 'Go online once today so this phone can check reserves' : null}
      action={<Button label="Request" disabled={stale || !readAmount(typed)} onPress={() => setAmount(tidy(typed))}/>}/>
  )
}

function Listen({amount, onBack}: {amount: string; onBack: () => void}) {
  const {phone} = useApp()
  const {radio} = phone.platform
  const [session, setSession] = useState<PayeeSession | null>(null)
  const current = useRef<PayeeSession | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stop = () => {}
    let live = true
    radio.prepare().then(() => {
      if (!live) return
      stop = radio.listen(phone.card, link => {
        // One payer at a time. A second one is turned away until this one ends.
        const step = current.current?.state.step
        if (step && step !== 'stopped') return link.close()
        const next = phone.receive(link, amount)
        current.current = next
        setSession(next)
      }, setError)
    }, reason => setError(plain(reason)))
    return () => {
      live = false
      current.current?.cancel()
      stop()
    }
  }, [radio, phone, amount])

  if (session) return <Steps key={session.request.requestId} session={session} amount={amount}
    onAgain={() => { current.current = null; setSession(null) }}/>
  return (
    <Screen center header={<Header title="Nearby" onBack={onBack}/>} footer={<Button label="Cancel" onPress={onBack}/>}>
      <View style={{marginVertical: 24}}><Rings/></View>
      <Text kind="action" announce>Requesting {pretty(amount)}</Text>
      {error && <Notice>{error}</Notice>}
      <Text kind="metadata" tone="muted" center style={{marginTop: 12}}>
        You show up as {phone.card.name} •••• {phone.card.suffix}. Keep this open while they pay.
      </Text>
      <Notice>Offline money can still fail to settle. Take only what you can afford to wait for.</Notice>
      {radio.simulated && <Text kind="metadata" tone="muted" style={{fontSize: 12}}>Simulated radio</Text>}
    </Screen>
  )
}

function Steps({session, amount, onAgain}: {session: PayeeSession; amount: string; onAgain: () => void}) {
  const {go} = useApp()
  const state = useSyncExternalStore<PayeeState>(run => session.subscribe(run), () => session.state)
  useEffect(() => {
    if (state.step === 'received') feel('claimStored')
    if (state.step === 'hand' && state.retry) feel('handRejected')
  }, [state])
  useEffect(() => {
    if (state.step === 'received' || state.step === 'stopped') return
    const deadline = session.request.expiresAtMs - Date.now()
    const wait = state.step === 'checking' || state.step === 'waiting' ? Math.min(12000, deadline) : deadline
    const timer = setTimeout(() => session.cancel(), Math.max(0, wait))
    return () => clearTimeout(timer)
  }, [session, state])
  const cancel = <Button label="Cancel" onPress={() => { session.cancel(); onAgain() }}/>

  if (state.step === 'stopped') return (
    <Moment title="No payment received" detail={state.reason} picture={<Arrive><Art name="illustrations/failed" width={280}/></Arrive>}
      footer={<><Button label="Try again" onPress={onAgain}/><Button label="Close" kind="plain" onPress={() => go({name: 'home'})}/></>}/>
  )
  if (state.step === 'waiting') return (
    <Moment title="Someone is connecting" detail={pretty(amount)} picture={<Spinner/>} footer={cancel}/>
  )
  if (state.step === 'joined') return (
    <Moment title={`${state.payer} is approving`} detail={`Reserve checked · ${pretty(amount)}`} picture={<Rings/>} footer={cancel}/>
  )
  if (state.step === 'hand') return (
    <HandScan mode="release" key={String(state.retry)} onPalms={([palm], simulated) => session.release(palm, simulated)}
      detail={state.retry ? `That hand didn’t match · ${pretty(amount)}` : `Receiving · ${pretty(amount)}`}
      onCancel={() => { session.cancel(); onAgain() }}/>
  )
  if (state.step === 'checking') return (
    <Moment title="Checking" detail={`${state.payer}’s phone is comparing the palm`} picture={<Spinner/>} footer={cancel}/>
  )
  return (
    <Moment title="Received offline" detail="Pending settlement · funds may fail" picture={<Arrive><Art name="illustrations/pending" width={280}/></Arrive>}
      footer={<><Button label="View receipt" onPress={() => go({name: 'receipt', direction: 'in', id: state.paymentId})}/>
        <Button label="Done" kind="plain" onPress={() => go({name: 'home'})}/></>}>
      <Text kind="title" center>{pretty(amount)}</Text>
    </Moment>
  )
}
