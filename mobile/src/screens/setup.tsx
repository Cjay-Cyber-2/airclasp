import {useState} from 'react'
import {TextInput} from 'react-native'
import {START_BALANCE} from '../app/phone.ts'
import {Arrive, Art, Button, Header, Moment, Notice, Screen, Spinner, Text} from '../ui/parts.tsx'
import {color, font, radius, size} from '../ui/theme.ts'
import {useApp, useTask} from './context.ts'
import {HandScan} from './hand-scan.tsx'

export function Setup() {
  const {phone} = useApp()
  const [asking, setAsking] = useState(false)
  const [name, setName] = useState('')
  const task = useTask()
  if (!asking) return (
    <Moment title="Money in your hands." detail="Offline payments on Stellar"
      picture={<Arrive><Art name="brand/glass" width={280}/></Arrive>}
      footer={<Button label="Get started" onPress={() => setAsking(true)}/>}/>
  )
  if (task.busy) return (
    <Moment title="Making your wallet" detail="This takes a few seconds on Stellar's test network" picture={<Spinner/>}/>
  )
  const submit = () => void task.run(() => phone.createWallet(name))
  return (
    <Screen header={<Header title="Your wallet" onBack={() => setAsking(false)}/>}
      footer={<Button label="Create test wallet" disabled={!name.trim()} onPress={submit}/>}>
      <Text kind="title" weight="bold" style={{fontSize: 25, marginTop: 24}}>What should people see?</Text>
      <Text kind="metadata" tone="muted" style={{marginTop: 8}}>This name appears on the other phone when you pay or get paid.</Text>
      <TextInput value={name} onChangeText={setName} maxLength={24} autoFocus placeholder="Your name"
        placeholderTextColor={color.muted} accessibilityLabel="Your name" onSubmitEditing={() => name.trim() && submit()}
        style={{backgroundColor: color.surface, color: color.cream, fontFamily: font.medium, fontSize: size.action, borderRadius: radius.row, paddingHorizontal: 20, height: 56, marginTop: 24}}/>
      {task.error && <Notice>{task.error}</Notice>}
      <Text kind="metadata" tone="muted" style={{marginTop: 24}}>
        Airclasp makes a new account on Stellar's test network and puts {START_BALANCE} test USDC in it. It has no real value.
      </Text>
    </Screen>
  )
}

export function Enroll({onDone, onCancel}: {onDone: () => void; onCancel: () => void}) {
  const {phone} = useApp()
  const [reading, setReading] = useState(false)
  const task = useTask()
  if (reading) return (
    <HandScan mode="enroll" detail="Three looks at the same palm" onCancel={onCancel}
      onPalms={palms => {
        setReading(false)
        void task.run(() => phone.enroll(palms)).then(saved => saved && onDone())
      }}/>
  )
  if (task.busy) return <Moment title="Saving your palm" picture={<Spinner/>}/>
  return (
    <Moment title="Teach it your palm" detail="Needed once, before your first payment"
      picture={<Art name="motion/scan-guide" width={280}/>}
      footer={<>
        <Button label="Read my palm" onPress={() => setReading(true)}/>
        <Button label="Not now" kind="plain" onPress={onCancel}/>
      </>}>
      {task.error && <Notice>{task.error}</Notice>}
      <Text kind="metadata" tone="muted" center>
        Your palm lines become a code that is locked on this phone. No picture is kept. When you pay, the other phone reads your hand and sends its code back to yours to compare. Your phone's own lock still guards every payment.
      </Text>
    </Moment>
  )
}
