import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {View} from 'react-native'
import {suffix} from '../app/phone.ts'
import type {Peer} from '../app/platform.ts'
import {parseAmount} from '../airlock.ts'
import type {Link, PayerSession, PayerState} from '../core/protocol.ts'
import {formatUnits} from '../core/wallet.ts'
import {feel} from '../ui/haptics.ts'
import {Arrive, Art, Button, Card, Fact, Grab, Header, Moment, Notice, Rings, Row, Screen, Spinner, Text} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import {plain, useApp, useNow} from './context.ts'
import {HandScan} from './hand-scan.tsx'
import {AmountEntry, readAmount, tidy} from './reserve.tsx'

const ANSWER_MS = 12_000

export function Send() {
  const {phone, go} = useApp()
  const [typed, setTyped] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  const available = phone.wallet.available(useNow())
  if (amount) return <Pay amount={amount} onBack={() => setAmount(null)}/>
  const units = readAmount(typed)
  return (
    <AmountEntry title="Send nearby" amount={typed} onChange={setTyped} onBack={() => go({name: 'home'})}
      detail={`${formatUnits(available)} USDC available`}
      error={units && units > available ? 'Not enough in your offline reserve. Add funds while online.' : null}
      action={<Button label="Find recipient" disabled={!units || units > available} onPress={() => setAmount(tidy(typed))}/>}/>
  )
}

export const pretty = (amount: string) => `${formatUnits(parseAmount(amount))} USDC`

function Pay({amount, onBack}: {amount: string; onBack: () => void}) {
  const {phone} = useApp()
  const [session, setSession] = useState<PayerSession | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const link = useRef<Link | null>(null)
  const active = useRef(true)

  const leave = () => setSession(null)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  // Leaving a payment, for any reason, tells the other phone and hangs up.
  useEffect(() => session ? () => {
    session.cancel()
    link.current?.close()
  } : undefined, [session])

  const pick = async (peer: Peer) => {
    feel('recipientSelected')
    setProblem(null)
    try {
      const opened = await phone.platform.radio.connect(peer.id)
      if (!active.current) return opened.close()
      link.current = opened
      const next = phone.pay(opened)
      next.subscribe(state => {
        if (state.step !== 'offered') return
        try {
          if (suffix(state.request.to) !== peer.suffix) throw new Error('Account changed. Choose the recipient again.')
          phone.select(next, amount)
        } catch (error) {
          setProblem(plain(error))
          next.cancel()
        }
      })
      setSession(next)
    } catch (error) {
      setProblem(plain(error))
    }
  }
  if (!session) return <FindPeople amount={amount} problem={problem} onPick={pick} onBack={onBack}/>
  return <Steps session={session} amount={amount} problem={problem} onLeave={leave}/>
}

function FindPeople({amount, problem, onPick, onBack}: {
  amount: string; problem: string | null; onPick: (peer: Peer) => Promise<void>; onBack: () => void
}) {
  const {radio} = useApp().phone.platform
  const [peers, setPeers] = useState<Peer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  useEffect(() => {
    let stop = () => {}
    let live = true
    radio.prepare().then(() => { if (live) stop = radio.find(setPeers, setError) }, reason => setError(plain(reason)))
    return () => { live = false; stop() }
  }, [radio])
  return (
    <Screen header={<Header title="Nearby" onBack={onBack}/>} center>
      <View style={{marginVertical: 16}}><Rings width={220}/></View>
      <Text kind="action" announce>{picking ? 'Connecting' : `Sending ${pretty(amount)}`}</Text>
      {(problem ?? error) && <Notice>{problem ?? error}</Notice>}
      <View style={{alignSelf: 'stretch', gap: 12, marginTop: 24}}>
        {peers.map(peer => (
          <Row key={peer.id} surface icon="ui/person" title={peer.name} end={`•••• ${peer.suffix}`} endTone="copper"
            onPress={() => {
              if (picking) return
              setPicking(true)
              void onPick(peer).finally(() => setPicking(false))
            }}/>
        ))}
      </View>
      <Text kind="metadata" tone="muted" center style={{marginTop: 24}}>
        {peers.length ? 'Check the account with the recipient.' : 'Ask them to open Receive and enter the same amount.'}
      </Text>
      {radio.simulated && <Text kind="metadata" tone="muted" center style={{marginTop: 8, fontSize: 12}}>Simulated radio</Text>}
    </Screen>
  )
}

function Steps({session, amount, problem, onLeave}: {
  session: PayerSession; amount: string; problem: string | null; onLeave: () => void
}) {
  const {phone, go} = useApp()
  const state = useSyncExternalStore<PayerState>(run => session.subscribe(run), () => session.state)
  const [mismatch, setMismatch] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const after = formatUnits(phone.wallet.available(Date.now()) - parseAmount(amount))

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

  if (state.step === 'stopped') return (
    <Moment title="No payment sent" detail={problem ?? state.reason} picture={<Arrive><Art name="illustrations/failed" width={280}/></Arrive>}
      footer={<><Button label="Try again" onPress={onLeave}/><Button label="Close" kind="plain" onPress={() => go({name: 'home'})}/></>}/>
  )
  if (state.step === 'connecting' || state.step === 'offered' || state.step === 'asking') return (
    <Moment title="Checking the request" detail={pretty(amount)} picture={<Spinner/>}
      footer={<Button label="Cancel" onPress={onLeave}/>}/>
  )
  const {name, to} = state.request
  if (state.step === 'accepted') return (
    <Screen center header={<Header title="Review payment" onBack={onLeave}/>}
      footer={<Button label="Authorize" busy={authorizing} onPress={() => {
        setAuthorizing(true)
        setNote(null)
        phone.authorize(session, state.request)
          .then(done => { if (!done) setNote('Your phone was not unlocked, so nothing was approved.') }, reason => setNote(plain(reason))).finally(() => setAuthorizing(false))
      }}/>}>
      <View style={{width: 86, height: 86, borderRadius: 43, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', marginTop: 32}}>
        <Art name="ui/person" width={46} tint={color.copper}/>
      </View>
      <Text kind="action" style={{fontSize: 20, marginTop: 20}}>{name} · {suffix(to)}</Text>
      <Text kind="title" announce style={{fontSize: 36, marginTop: 16, marginBottom: 28}}>{pretty(amount)}</Text>
      <Card>
        <Fact name="Request" value="Matches"/>
        <Fact name="Recipient" value={to}/>
        <Fact name="Reserve after" value={`${after} USDC`}/>
        <Fact name="Network" value="Stellar Testnet"/>
      </Card>
      {note && <Notice>{note}</Notice>}
      <Text kind="metadata" tone="muted" center style={{marginTop: 28}}>Open your hand after approval.</Text>
    </Screen>
  )
  if (mismatch) return (
    <Moment title="Palm didn’t match" detail="No payment sent" picture={<Arrive><Art name="illustrations/failed" width={280}/></Arrive>}
      footer={<>
        <Button label="Try again" onPress={() => setMismatch(false)}/>
        <Button label="Cancel" kind="plain" onPress={onLeave}/>
      </>}/>
  )
  if (state.step === 'approved') return (
    <HandScan mode="grab" detail={`${name} · ${pretty(amount)}`} onCancel={onLeave}
      onPalms={([palm], simulated) => {
        if (session.grab(palm, simulated) || session.state.step !== 'approved') return
        feel('handRejected')
        setMismatch(true)
      }}/>
  )
  if (state.step === 'armed') return (
    <Moment title={`Ready to send to ${name}`} detail={`Open your fist over ${name}’s phone`}
      picture={<Arrive><Grab/></Arrive>}
      footer={<Button label="Cancel" onPress={onLeave}/>}>
      <Text kind="title" center style={{fontWeight: undefined}}>{pretty(amount)}</Text>
      {state.retry && <Notice>That hand didn’t match. Nothing was sent. Close your fist and try once more.</Notice>}
    </Moment>
  )
  if (state.step === 'sending') return (
    <Moment title={`Sending to ${name}`} detail="Waiting for the other phone to save it" picture={<Spinner/>}/>
  )
  const receipt = {name: 'receipt', direction: 'out', id: state.payment.paymentId} as const
  const delivered = state.step === 'delivered'
  return (
    <Moment title={delivered ? `Sent to ${name}` : 'Check payment'}
      detail={delivered ? 'Settles when either phone is online' : `${name}’s phone did not confirm it`}
      picture={<Arrive><Art name="illustrations/pending" width={280}/></Arrive>}
      footer={<><Button label="View receipt" onPress={() => go(receipt)}/><Button label="Done" kind="plain" onPress={() => go({name: 'home'})}/></>}>
      <Text kind="title" center>{pretty(amount)}</Text>
      {!delivered && <Text kind="metadata" tone="muted" center style={{marginTop: 8}}>
        It may have arrived. The money stays set aside so it can’t be spent twice.
      </Text>}
    </Moment>
  )
}
