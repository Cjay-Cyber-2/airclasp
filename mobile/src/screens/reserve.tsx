import {useState} from 'react'
import {View} from 'react-native'
import {parseAmount} from '../airlock.ts'
import {formatUnits} from '../core/wallet.ts'
import {Art, Button, Card, Fact, Header, Keypad, Moment, Notice, Screen, Spinner, Text} from '../ui/parts.tsx'
import {useApp, useNow, useOnline, useTask, useWallet} from './context.ts'
import {day} from './words.ts'

const back = {name: 'home'} as const

export function Reserve() {
  const {phone, go} = useApp()
  const {reserve} = useWallet()
  const online = useOnline()
  const now = useNow()
  const task = useTask()
  const open = reserve && !reserve.closed
  const expired = open && now >= reserve.expiresAt * 1000
  const refundable = open && now >= reserve.claimDeadline * 1000
  if (task.busy) return <Moment title="Taking back your money" detail="Waiting for Stellar" picture={<Spinner/>}/>
  return (
    <Moment header={<Header title="Offline reserve" onBack={() => go(back)}/>}
      title={open ? 'Ready without internet' : 'Nothing set aside yet'}
      detail={open ? 'Available for nearby payments' : 'Set money aside once, then pay offline'}
      picture={<View style={{alignItems: 'center'}}>
        <Art name="illustrations/empty-reserve" width={230}/>
        <Text kind="title">{formatUnits(phone.wallet.available(now))} USDC</Text>
      </View>}
      footer={refundable
        ? <Button label="Take back what is left" disabled={!online} onPress={() => void task.run(() => phone.takeBack())}/>
        : <Button label="Add funds" disabled={!online || !!expired} onPress={() => go({name: 'fund'})}/>}>
      {!online && <Notice>Adding funds needs the internet.</Notice>}
      {task.error && <Notice>{task.error}</Notice>}
      {open && (
        <Card>
          <Fact name="Locked on Stellar" value={`${formatUnits(reserve.remaining)} USDC`}/>
          <Fact name={expired ? 'Offline paying ended' : 'Pay offline until'} value={day(reserve.expiresAt)}/>
          <Fact name="Take back from" value={day(reserve.claimDeadline)}/>
        </Card>
      )}
    </Moment>
  )
}

export function Fund() {
  const {phone, go} = useApp()
  const {walletBalance} = useWallet()
  const [amount, setAmount] = useState('')
  const task = useTask()
  const inAccount = BigInt(walletBalance ?? '0')
  if (task.busy) return <Moment title="Setting money aside" detail="Locking it on Stellar" picture={<Spinner/>}/>
  const units = readAmount(amount)
  const add = async () => {
    if (await task.run(() => phone.addFunds(units!.toString()))) go({name: 'reserve'})
  }
  return (
    <AmountEntry title="Add funds" amount={amount} onChange={setAmount} onBack={() => go({name: 'reserve'})}
      detail={`${formatUnits(inAccount)} USDC in your account`} error={units && units > inAccount ? 'Not enough test USDC in your account.' : task.error}
      note="Set aside test USDC for anyone nearby. You can reclaim unused funds after the claim window."
      action={<Button label="Set aside" disabled={!units || units > inAccount} onPress={() => void add()}/>}/>
  )
}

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

export function AmountEntry({title, amount, onChange, onBack, detail, note, error, action}: {
  title: string; amount: string; onChange: (amount: string) => void; onBack: () => void
  detail: string; note?: string; error?: string | null; action: React.ReactNode
}) {
  return (
    <Screen header={<Header title={title} onBack={onBack}/>} footer={action}>
      <View style={{flexGrow: 1, justifyContent: 'center', alignItems: 'center', minHeight: 170}}>
        <Text tone="copper">USDC</Text>
        <Text kind="balance" announce tone={amount ? 'cream' : 'muted'}>{amount || '0.00'}</Text>
        <Text kind="metadata" tone="muted">{detail}</Text>
        {note && <Text kind="metadata" tone="muted" center style={{marginTop: 12, maxWidth: 300}}>{note}</Text>}
        {error && <Notice>{error}</Notice>}
      </View>
      <Keypad amount={amount} onChange={onChange}/>
    </Screen>
  )
}
