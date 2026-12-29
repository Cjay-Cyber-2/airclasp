import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {View} from 'react-native'
import {OUT_OF_RANGE, type PayeeSession, type PayeeState} from '../core/protocol.ts'
import {MAX_SNAPSHOT_AGE_MS} from '../core/wallet.ts'
import {feel} from '../ui/haptics.ts'
import {Button, Face, Moment, Notice, Row, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {plain, useApp, useNow, useOnline, useScreen, useSync, useWallet} from './context.ts'
import {HandScan} from './hand-scan.tsx'
import {AmountEntry, pretty, readAmount, tidy} from './money.tsx'

export function Receive() {
  const {back} = useApp()
  const {syncedAtMs} = useWallet()
  const now = useNow()
  const online = useOnline()
  const {now: sync} = useSync()
  const [typed, setTyped] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  // Money set aside a minute ago on the other phone is only accepted once this phone has seen it.
  useEffect(() => { if (online) sync() }, [online, sync, amount])
  if (amount) return <Listen amount={amount} onBack={() => setAmount(null)}/>
  const stale = !online && (syncedAtMs === null || now - syncedAtMs > MAX_SNAPSHOT_AGE_MS)
  return (
    <AmountEntry title="Receive" amount={typed} onChange={setTyped} onBack={back} detail="How much are they paying you?"
      error={stale ? 'Go online once today, so this phone can check that people really have the money.' : null}
      note="An offline payment can still fail to settle. Take it from people you trust."
      action={<Button label="Ask for it" disabled={stale || !readAmount(typed)} onPress={() => setAmount(tidy(typed))}/>}/>
  )
}

function Listen({amount, onBack}: {amount: string; onBack: () => void}) {
  const {phone} = useApp()
  const {radio} = phone.platform
  useScreen(true)
  const online = useOnline()
  const {now: sync} = useSync()
  const [session, setSession] = useState<PayeeSession | null>(null)
  const current = useRef<PayeeSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stop = () => {}
    let live = true
    setError(null)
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
    }, reason => { if (live) setError(plain(reason)) })
    return () => {
      live = false
      current.current?.cancel()
      stop()
    }
  }, [radio, phone, amount, attempt])

  if (session) return <Steps key={session.request.requestId} session={session} amount={amount}
    onAgain={() => { current.current = null; setSession(null); if (online) sync() }}/>
  return (
    <Moment mood={error ? 'apart' : 'loop'} amount={pretty(amount)} title={error ? 'Not ready yet' : 'Waiting for them to pay'}
      detail={error ? undefined : 'Ask them to press Send and choose you. Keep this screen open.'}
      footer={<>
        {error && <Button label="Try again" onPress={() => setAttempt(attempt + 1)}/>}
        <Button label="Cancel" kind="quiet" onPress={onBack}/>
      </>}>
      {error ? <Notice>{error}</Notice> : (
        <View style={{backgroundColor: color.surface, borderRadius: radius.card, marginTop: 20, paddingVertical: 4}}>
          <Row left={<Face name={phone.card.name} size={48} bold/>} title={phone.card.name} detail="How you show up to them" end={phone.card.suffix} endTone="copper"/>
        </View>
      )}
      {radio.simulated && <Text kind="metadata" tone="muted" style={{marginTop: 12}}>Simulated radio</Text>}
    </Moment>
  )
}

function Steps({session, amount, onAgain}: {session: PayeeSession; amount: string; onAgain: () => void}) {
  const {go} = useApp()
  const {incoming} = useWallet()
  const online = useOnline()
  const state = useSyncExternalStore<PayeeState>(run => session.subscribe(run), () => session.state)
  useEffect(() => {
    if (state.step === 'received') feel('claimStored')
    if (state.step === 'hand' && state.retry) feel('handRejected')
  }, [state])
  // A connection that broke before anything was agreed is not news. Their phone simply tries again.
  const joined = useRef(false)
  if (state.step !== 'waiting' && state.step !== 'stopped') joined.current = true
  const broken = state.step === 'stopped' && state.reason === OUT_OF_RANGE && !joined.current
  useEffect(() => { if (broken) onAgain() }, [broken])
  useEffect(() => {
    if (state.step === 'received' || state.step === 'stopped') return
    const deadline = session.request.expiresAtMs - Date.now()
    const wait = state.step === 'checking' || state.step === 'waiting' ? Math.min(12000, deadline) : deadline
    const timer = setTimeout(() => session.cancel(), Math.max(0, wait))
    return () => clearTimeout(timer)
  }, [session, state])
  const cancel = <Button label="Cancel" kind="quiet" onPress={() => { session.cancel(); onAgain() }}/>
  const home = () => go({name: 'home'})

  if (state.step === 'stopped' && !broken) return (
    <Moment mood="apart" title="No payment received" detail={state.reason}
      footer={<><Button label="Try again" onPress={onAgain}/><Button label="Close" kind="plain" onPress={home}/></>}/>
  )
  if (state.step === 'waiting' || state.step === 'stopped') return <Moment amount={pretty(amount)} title="Someone is connecting" footer={cancel}/>
  if (state.step === 'joined' || state.step === 'hand' || state.step === 'checking') return (
    <HandScan mode="release" onPalms={([palm], simulated) => session.release(palm, simulated)}
      detail={state.step === 'hand' && state.retry ? 'That hand didn’t match. Try once more' : `${pretty(amount)} USDC from ${state.payer}`}
      onCancel={() => { session.cancel(); onAgain() }}
      instead={state.step === 'joined' ? (
        <Moment amount={pretty(amount)} title={`${state.payer} is approving it`} detail="They have the money set aside. Get ready for their hand." footer={cancel}/>
      ) : state.step === 'checking' ? (
        <Moment amount={pretty(amount)} title="Checking the hand" detail={`${state.payer}’s phone is comparing it`} footer={cancel}/>
      ) : undefined}/>
  )
  const payment = incoming.find(({paymentId}) => paymentId === state.paymentId)!
  const footer = (
    <>
      <Button label="Done" kind="dark" onPress={home}/>
      <Button label="See receipt" kind="ink" onPress={() => go({name: 'receipt', direction: 'in', id: state.paymentId})}/>
    </>
  )
  if (payment.status === 'settled') return (
    <Moment bold="cream" mood="clasp" amount={pretty(amount)} title="Payment settled" detail="It’s in your wallet, on Stellar." footer={footer}/>
  )
  if (online && payment.status === 'pending') return (
    <Moment bold mood="loop" amount={pretty(amount)} title="Payment received" detail="Saved on this phone. Settling on Stellar now." footer={footer}/>
  )
  return (
    <Moment bold mood="clasp" amount={pretty(amount)} title="Payment received" detail="Saved on this phone. It settles by itself when you have internet, and can still fail until then." footer={footer}/>
  )
}
