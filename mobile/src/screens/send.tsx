import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {View} from 'react-native'
import {suffix} from '../app/phone.ts'
import type {Peer} from '../app/platform.ts'
import {parseAmount} from '../airlock.ts'
import {OUT_OF_RANGE, type Link, type PayerSession, type PayerState} from '../core/protocol.ts'
import {formatUnits} from '../core/wallet.ts'
import {feel} from '../ui/haptics.ts'
import {Creases} from '../ui/motion.tsx'
import {Button, Card, Face, Fact, Header, Moment, Notice, Row, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {plain, useApp, useNow, useOnline, useScreen, useWallet} from './context.ts'
import {HandScan} from './hand-scan.tsx'
import {AmountEntry, pretty, readAmount, tidy} from './money.tsx'
import {EnterPin} from './pin.tsx'

const ANSWER_MS = 12_000
/** A fresh connection sometimes breaks at once. Nothing is agreed yet, so it is safe to try again. */
const JOIN_TRIES = 3
/** Phones that are ready usually see each other in a second or two. */
const SLOW_MS = 10_000

export function Send() {
  const {phone, back} = useApp()
  const [typed, setTyped] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  const available = phone.wallet.available(useNow())
  if (amount) return <Pay amount={amount} onBack={() => setAmount(null)}/>
  const units = readAmount(typed)
  return (
    <AmountEntry title="Send" amount={typed} onChange={setTyped} onBack={back}
      detail={`${formatUnits(available)} USDC ready to pay offline`}
      error={units && units > available ? 'That is more than you set aside. You can add more when you have internet.' : null}
      action={<Button label="Find them" disabled={!units || units > available} onPress={() => setAmount(tidy(typed))}/>}/>
  )
}

function Pay({amount, onBack}: {amount: string; onBack: () => void}) {
  const {phone} = useApp()
  const [open, setOpen] = useState<{session: PayerSession; link: Link} | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  /** Goes up when the person leaves, so a connection that is still being made is dropped. */
  const visit = useRef(0)
  useScreen(true)

  const leave = () => {
    visit.current++
    setJoining(false)
    setOpen(null)
  }
  useEffect(() => () => { visit.current++ }, [])
  // Leaving a payment, for any reason, tells the other phone and hangs up.
  useEffect(() => open ? () => {
    open.session.cancel()
    open.link.close()
  } : undefined, [open])

  const pick = async (peer: Peer, tries = 1) => {
    if (tries === 1) feel('recipientSelected')
    setProblem(null)
    const mine = visit.current
    try {
      const opened = await phone.platform.radio.connect(peer.id)
      if (visit.current !== mine) return opened.close()
      const next = phone.pay(opened)
      let agreed = false
      next.subscribe(state => {
        if (state.step === 'accepted') agreed = true
        if (state.step === 'stopped' && !agreed && state.reason.startsWith(OUT_OF_RANGE) && tries < JOIN_TRIES && visit.current === mine) {
          setJoining(true)
          void pick(peer, tries + 1)
        }
        if (state.step !== 'offered') return
        try {
          if (suffix(state.request.to) !== peer.suffix) throw new Error('Their account changed. Choose them again.')
          phone.select(next, amount)
        } catch (error) {
          setProblem(plain(error))
          next.cancel()
        }
      })
      setOpen({session: next, link: opened})
      setJoining(false)
    } catch (error) {
      if (visit.current !== mine) return
      setJoining(false)
      setOpen(null)
      setProblem(plain(error))
    }
  }
  if (!open) return <FindPeople amount={amount} problem={problem} onPick={pick} onBack={onBack}/>
  return <Steps session={open.session} amount={amount} problem={problem} onLeave={leave} joining={joining}/>
}

function FindPeople({amount, problem, onPick, onBack}: {
  amount: string; problem: string | null; onPick: (peer: Peer) => Promise<void>; onBack: () => void
}) {
  const {radio} = useApp().phone.platform
  const [peers, setPeers] = useState<Peer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const alone = !error && !peers.length
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!alone) return
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [alone])
  useEffect(() => {
    let stop = () => {}
    let live = true
    setError(null)
    radio.prepare().then(() => { if (live) stop = radio.find(setPeers, setError) }, reason => { if (live) setError(plain(reason)) })
    return () => { live = false; stop() }
  }, [radio, attempt])
  return (
    <Screen header={<Header title={`Sending ${pretty(amount)} USDC`} onBack={onBack}/>}
      footer={error && <Button label="Try again" onPress={() => setAttempt(attempt + 1)}/>}>
      <View style={{flexGrow: 1, minHeight: 230, alignItems: 'center', justifyContent: 'center'}}>
        {!error && <Creases size={150} label="Looking for people nearby"/>}
      </View>
      <Text kind="title" announce>{picking ? `Connecting to ${picking}` : peers.length ? 'Who are you paying?' : 'Looking for people nearby'}</Text>
      <Text tone="muted" style={{marginTop: 8}}>
        {peers.length ? 'Check that the last 4 letters match their screen.' : `Ask them to press Receive and type ${pretty(amount)}.`}
      </Text>
      {slow && !radio.simulated && <Text kind="metadata" tone="muted" announce style={{marginTop: 12}}>
        Still nobody? Hold the phones close together. On Android 11 or older, Location must be on too.
      </Text>}
      {(problem ?? error) && <Notice>{problem ?? error}</Notice>}
      <View style={{gap: 10, marginTop: 20}}>
        {peers.map(peer => (
          <View key={peer.id} style={{backgroundColor: color.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 4}}>
            <Row left={<Face name={peer.name} size={48} bold/>} title={peer.name} detail="Nearby" end={peer.suffix} endTone="copper" chevron
              onPress={() => {
                if (picking) return
                setPicking(peer.name)
                void onPick(peer).finally(() => setPicking(null))
              }}/>
          </View>
        ))}
      </View>
      {radio.simulated && <Text kind="metadata" tone="muted" style={{marginTop: 14}}>Simulated radio</Text>}
    </Screen>
  )
}

function Steps({session, joining, amount, problem, onLeave}: {
  session: PayerSession; joining: boolean; amount: string; problem: string | null; onLeave: () => void
}) {
  const {phone, go} = useApp()
  const {outgoing} = useWallet()
  const online = useOnline()
  const state = useSyncExternalStore<PayerState>(run => session.subscribe(run), () => session.state)
  const [mismatch, setMismatch] = useState(false)
  const [asking, setAsking] = useState(false)
  const after = formatUnits(phone.wallet.available(Date.now()) - parseAmount(amount))
  const home = () => go({name: 'home'})

  useEffect(() => {
    if (state.step === 'armed') feel(state.retry ? 'handRejected' : 'grabArmed')
  }, [state])
  const waiting = state.step === 'connecting' || state.step === 'asking'
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => session.cancel(), ANSWER_MS)
    return () => clearTimeout(timer)
  }, [waiting, session])

  useEffect(() => {
    if (state.step !== 'approved' && state.step !== 'armed') return
    const timer = setTimeout(() => session.cancel(), Math.max(0, state.request.expiresAtMs - Date.now()))
    return () => clearTimeout(timer)
  }, [session, state])

  if (state.step === 'stopped' && !joining) return (
    <Moment mood="apart" title="No payment sent" detail={problem ?? state.reason}
      footer={<><Button label="Try again" onPress={onLeave}/><Button label="Close" kind="plain" onPress={home}/></>}/>
  )
  if (state.step === 'stopped' || state.step === 'connecting' || state.step === 'offered' || state.step === 'asking') return (
    <Moment title="Checking their request" amount={pretty(amount)} footer={<Button label="Cancel" kind="quiet" onPress={onLeave}/>}/>
  )
  const {name, to} = state.request
  const instead = state.step === 'accepted' && asking ? (
    <EnterPin title="Enter your PIN" detail={`Pay ${pretty(amount)} USDC to ${name}`} onBack={() => setAsking(false)}
      check={pin => phone.authorize(session, state.request, pin)} onDone={() => setAsking(false)}/>
  ) : state.step === 'accepted' ? (
    <Screen header={<Header title="Check the payment" onBack={onLeave}/>} footer={<Button label="Continue" onPress={() => setAsking(true)}/>}>
      <View style={{flexGrow: 1, justifyContent: 'center', paddingVertical: 24, gap: 14}}>
        <Face name={name} size={84} bold/>
        <View>
          <Text kind="heading">{name}</Text>
          <Text kind="balance" announce numberOfLines={1} style={{fontSize: 64, lineHeight: 72}}>{pretty(amount)}<Text kind="title"> USDC</Text></Text>
        </View>
      </View>
      <Card>
        <Fact name="Their request" value="Matches" tone="good"/>
        <Fact name="Their account" value={`${to.slice(0, 6)}…${to.slice(-6)}`}/>
        <Fact name="You’ll have left" value={`${after} USDC`}/>
        <Fact name="Network" value="Stellar test network"/>
      </Card>
      <Text kind="metadata" tone="muted" style={{marginTop: 16}}>Next: your PIN, then your hand.</Text>
    </Screen>
  ) : mismatch ? (
    <Moment mood="apart" title="That palm didn’t match" detail="Nothing was sent. Use the hand you taught it, clean and dry, and wipe the camera. New henna, ink or a cut on your palm? Teach it again in Settings."
      footer={<><Button label="Try again" onPress={() => setMismatch(false)}/><Button label="Cancel" kind="plain" onPress={onLeave}/></>}/>
  ) : undefined
  if (state.step === 'accepted' || state.step === 'approved') return (
    <HandScan mode="grab" detail={`${pretty(amount)} USDC for ${name}`} onCancel={onLeave} instead={instead}
      onPalms={([palm], simulated) => {
        if (session.grab(palm, simulated) || session.state.step !== 'approved') return
        feel('handRejected')
        setMismatch(true)
      }}/>
  )
  if (state.step === 'armed') return (
    <Moment bold mood="clasp" amount={pretty(amount)} title="It’s in your hand" detail={`Keep your fist closed, hold it over ${name}’s phone, then open it.`}
      footer={<Button label="Cancel" kind="dark" onPress={onLeave}/>}>
      {state.retry && <Text tone="obsidian" weight="bold" announce style={{marginTop: 14}}>That hand didn’t match. Nothing was sent. Wipe your palm and their camera, close your fist and try once more.</Text>}
    </Moment>
  )
  if (state.step === 'sending') return <Moment amount={pretty(amount)} title={`Handing it to ${name}`} detail="Waiting for their phone to save it"/>

  const {paymentId} = state.payment
  const settled = outgoing.some(payment => payment.paymentId === paymentId && payment.settled)
  const footer = (
    <>
      <Button label="Done" kind="dark" onPress={home}/>
      <Button label="See receipt" kind="ink" onPress={() => go({name: 'receipt', direction: 'out', id: paymentId})}/>
    </>
  )
  if (settled) return <Moment bold="cream" mood="clasp" amount={pretty(amount)} title="Payment settled" detail={`${name} has it in their wallet, on Stellar.`} footer={footer}/>
  if (state.step === 'delivered') return (
    <Moment bold mood="clasp" amount={pretty(amount)} title={`Sent to ${name}`} detail={online ? 'Settling on Stellar now.' : `It settles by itself when ${name}’s phone has internet.`} footer={footer}/>
  )
  return (
    <Moment mood="apart" amount={pretty(amount)} title={`${name}’s phone didn’t confirm it`}
      detail="It may still have arrived, so don’t pay twice. The money stays set aside until you know."
      footer={<><Button label="See receipt" onPress={() => go({name: 'receipt', direction: 'out', id: paymentId})}/><Button label="Done" kind="plain" onPress={home}/></>}/>
  )
}
