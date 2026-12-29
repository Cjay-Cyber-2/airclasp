import {useState, type ReactNode} from 'react'
import {View} from 'react-native'
import {parseAmount} from '../airlock.ts'
import {suffix} from '../app/phone.ts'
import {formatUnits} from '../core/wallet.ts'
import {Keypad} from '../ui/pad.tsx'
import {Button, Card, Fact, Header, Input, Moment, Notice, Screen, Text} from '../ui/parts.tsx'
import {radius} from '../ui/theme.ts'
import {useApp, useNow, useOnline, useTask, useWallet} from './context.ts'
import {EnterPin} from './pin.tsx'
import {day, short} from './words.ts'

/** Atomic units, or null while the typed amount is not a payment yet. */
export function readAmount(amount: string): bigint | null {
  try {
    return parseAmount(tidy(amount))
  } catch {
    return null
  }
}
/** "15." and ".5" are fine while typing. The other phone always gets "15" and "0.5". */
export const tidy = (amount: string) => amount.replace(/^\./, '0.').replace(/\.$/, '')
export const pretty = (amount: string) => formatUnits(parseAmount(amount))

export function AmountEntry({title, amount, onChange, onBack, detail, note, error, action, picks}: {
  title: string; amount: string; onChange: (amount: string) => void; onBack: () => void
  detail: string; note?: string; error?: string | null; action: ReactNode; picks?: string[]
}) {
  return (
    <Screen header={<Header title={title} onBack={onBack}/>} footer={action}>
      <View style={{flexGrow: 1, justifyContent: 'center', minHeight: 170, paddingVertical: 12}}>
        <Text kind="balance" announce numberOfLines={1} tone={amount ? 'cream' : 'muted'} style={{fontSize: 68, lineHeight: 76}}>
          {amount || '0'}<Text kind="title" tone={amount ? 'cream' : 'muted'}> USDC</Text>
        </Text>
        <Text tone="muted" style={{marginTop: 4}}>{detail}</Text>
        {error ? <Notice>{error}</Notice> : note && <Notice calm>{note}</Notice>}
      </View>
      {picks && <View style={{flexDirection: 'row', gap: 8, marginBottom: 6}}>
        {picks.map(pick => <Button key={pick} small kind="quiet" label={pick} style={{flex: 1}} onPress={() => onChange(pick)}/>)}
      </View>}
      <Keypad amount={amount} onChange={onChange}/>
    </Screen>
  )
}

/** Asks for the PIN when this phone holds the key. A wallet app asks its owner itself. */
function useApproval() {
  const {phone} = useApp()
  const own = useWallet().kind === 'airclasp'
  const [asking, setAsking] = useState<{reason: string; act: (pin: string | null) => void} | null>(null)
  return {
    approve: (reason: string, act: (pin: string | null) => void) => own ? setAsking({reason, act}) : act(null),
    question: asking && <EnterPin title="Enter your PIN" detail={asking.reason} onBack={() => setAsking(null)}
      check={pin => phone.checkPin(pin)} onDone={pin => { setAsking(null); asking.act(pin) }}/>,
  }
}
const useWaiting = () => useWallet().kind !== 'airclasp' ? 'Approve it in your wallet, then come back here' : 'This takes a few seconds on Stellar'

export function Reserve() {
  const {phone, go, back} = useApp()
  const {reserve} = useWallet()
  const online = useOnline()
  const now = useNow()
  const task = useTask()
  const waiting = useWaiting()
  const open = reserve && !reserve.closed
  const expired = open && now >= reserve.expiresAt * 1000
  const refundable = open && now >= reserve.claimDeadline * 1000
  if (task.busy) return <Moment title="Taking back your money" detail={waiting}/>
  return (
    <Screen header={<Header title="Money set aside" onBack={back}/>}
      footer={refundable
        ? <Button label="Take back what is left" disabled={!online} onPress={() => void task.run(() => phone.takeBack())}/>
        : <Button label={open ? 'Add more' : 'Set money aside'} icon="ui/add" disabled={!online || !!expired} onPress={() => go({name: 'fund'})}/>}>
      <Text kind="balance" numberOfLines={1} style={{marginTop: 20}}>{formatUnits(phone.wallet.available(now))}<Text kind="heading"> USDC</Text></Text>
      <Text tone="muted" style={{marginTop: 4, marginBottom: 24}}>
        {expired ? 'The offline time has ended.' : 'You can spend this with no internet, on this phone only.'}
      </Text>
      {open && (
        <Card>
          <Fact name="Locked on Stellar" value={`${formatUnits(reserve.remaining)} USDC`}/>
          <Fact name={expired ? 'Offline paying ended' : 'Pay offline until'} value={day(reserve.expiresAt)}/>
          <Fact name="You can take it back from" value={day(reserve.claimDeadline)}/>
        </Card>
      )}
      <Text kind="metadata" tone="muted" style={{marginTop: 20}}>
        The money is locked while you’re online so nobody can be promised the same coins twice. The days between the two dates give people you paid time to settle.
      </Text>
      {!online && <Notice>Adding money needs the internet.</Notice>}
      {task.error && <Notice>{task.error}</Notice>}
    </Screen>
  )
}

export function Fund() {
  const {phone, go, back} = useApp()
  const {walletBalance} = useWallet()
  const online = useOnline()
  const [amount, setAmount] = useState('')
  const task = useTask()
  const {approve, question} = useApproval()
  const waiting = useWaiting()
  const [done, setDone] = useState(false)
  const held = BigInt(walletBalance ?? '0')
  const units = readAmount(amount)
  if (question) return question
  if (task.busy) return <Moment title="Setting your money aside" amount={pretty(tidy(amount))} detail={waiting}/>
  if (done) return (
    <Moment mood="clasp" title="Set aside. You can pay offline now" amount={pretty(tidy(amount))}
      footer={<Button label="Done" onPress={() => go({name: 'home'})}/>}/>
  )
  const add = (pin: string | null) => void task.run(() => phone.addFunds(units!.toString(), pin)).then(ok => { if (ok) setDone(true) })
  return (
    <AmountEntry title="Set money aside" amount={amount} onChange={setAmount} onBack={back} picks={['10', '25', '50', '100']}
      detail={`${formatUnits(held)} USDC in your wallet`}
      error={!online ? 'Setting money aside needs the internet.' : units && units > held ? 'That is more than your wallet holds.' : task.error}
      action={held === 0n && online
        ? <Button label="Add money first" onPress={() => go({name: 'topup'})}/>
        : <Button label="Set aside" disabled={!online || !units || units > held}
            onPress={() => approve(`Set aside ${pretty(tidy(amount))} USDC for offline payments`, add)}/>}/>
  )
}

/** Free test money. On the test network this is what "adding money" means. */
export function TopUp() {
  const {phone, back} = useApp()
  const online = useOnline()
  const {xlmBalance} = useWallet()
  const task = useTask()
  const waiting = useWaiting()
  const [amount, setAmount] = useState('100')
  const [done, setDone] = useState(false)
  if (task.busy) return <Moment title="Adding test USDC" amount={amount} detail={waiting}/>
  if (done) return <Moment mood="clasp" title="Added to your wallet" amount={amount} footer={<Button label="Done" onPress={back}/>}/>
  return (
    <Screen header={<Header title="Add money" onBack={back}/>}
      footer={<Button label={`Add ${amount} test USDC`} disabled={!online}
        onPress={() => void task.run(() => phone.getTestUsdc(amount)).then(ok => { if (ok) setDone(true) })}/>}>
      <Text kind="title" style={{marginTop: 16}}>How much test money?</Text>
      <Text tone="muted" style={{marginTop: 8, marginBottom: 24}}>
        Airclasp runs on Stellar’s test network, so this money is free and has no real value.
      </Text>
      <View style={{flexDirection: 'row', gap: 10}}>
        {['50', '100', '200'].map(pick => (
          <Button key={pick} kind={pick === amount ? 'light' : 'quiet'} label={pick} style={{flex: 1, minHeight: 72, borderRadius: radius.row}} onPress={() => setAmount(pick)}/>
        ))}
      </View>
      <View style={{height: 24}}/>
      <Card>
        <Fact name="You swap" value={`about ${Number(amount) / 10} test XLM`}/>
        <Fact name="You hold" value={`${formatUnits(xlmBalance ?? '0')} test XLM`}/>
      </Card>
      {!online && <Notice>Adding money needs the internet.</Notice>}
      {task.error && <Notice>{task.error}</Notice>}
    </Screen>
  )
}

/** An ordinary Stellar payment to any address, for when there is internet. */
export function SendOnline() {
  const {phone, back, openLink} = useApp()
  const {walletBalance} = useWallet()
  const online = useOnline()
  const task = useTask()
  const {approve, question} = useApproval()
  const waiting = useWaiting()
  const [to, setTo] = useState('')
  const [chosen, setChosen] = useState(false)
  const [amount, setAmount] = useState('')
  const [tx, setTx] = useState<string | null>(null)
  const held = BigInt(walletBalance ?? '0')
  const units = readAmount(amount)
  if (question) return question
  if (task.busy) return <Moment title={`Sending to ${short(to)}`} amount={pretty(tidy(amount))} detail={waiting}/>
  if (tx) return (
    <Moment bold mood="clasp" title={`Sent to ${short(to)}`} amount={pretty(tidy(amount))} detail="Settled on Stellar"
      footer={<><Button kind="dark" label="Done" onPress={back}/><Button kind="ink" label="View on Stellar" onPress={() => openLink(phone.chain.txUrl(tx))}/></>}/>
  )
  if (!chosen) return (
    <Screen header={<Header title="Send online" onBack={back}/>}
      footer={<Button label="Continue" disabled={!/^G[A-Z2-7]{55}$/.test(to)} onPress={() => setChosen(true)}/>}>
      <Text kind="title" style={{marginTop: 16}}>Who are you paying?</Text>
      <Text tone="muted" style={{marginTop: 8}}>Paste their Stellar address. This works with any Stellar wallet that holds the same test USDC, and it needs the internet.</Text>
      <Input value={to} onChange={text => setTo(text.trim())} placeholder="G…" label="Stellar address" autoFocus/>
    </Screen>
  )
  const send = (pin: string | null) => void task.run(async () => setTx(await phone.sendOnline(to, tidy(amount), pin)))
  return (
    <AmountEntry title={`Send to ${short(to)}`} amount={amount} onChange={setAmount} onBack={() => setChosen(false)}
      detail={`${formatUnits(held)} USDC in your wallet`}
      error={!online ? 'This needs the internet.' : units && units > held ? 'That is more than your wallet holds.' : task.error}
      action={<Button label="Send" disabled={!online || !units || units > held}
        onPress={() => approve(`Send ${pretty(tidy(amount))} USDC to the account ending ${suffix(to)}`, send)}/>}/>
  )
}
