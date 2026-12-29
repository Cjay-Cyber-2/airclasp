import {useState} from 'react'
import {View} from 'react-native'
import deployment from '../deployment.json'
import {Button, Badge, Face, Group, Header, Input, Notice, Row, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp, useTask, useWallet} from './context.ts'
import {EnterPin} from './pin.tsx'
import {WalletLogo} from './wallet.tsx'
import {short, walletName} from './words.ts'

export function Settings() {
  const {phone, go, openLink} = useApp()
  const {account, name, kind} = useWallet()
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [radio, setRadio] = useState<string | null>(null)
  const task = useTask()
  if (removing) return (
    <EnterPin title="Remove your palm" detail="Enter your PIN to delete the palm code from this phone. You’ll need to teach it again before you can pay."
      onBack={() => setRemoving(false)} check={pin => phone.checkPin(pin)}
      onDone={() => void task.run(() => phone.forgetPalm()).then(() => setRemoving(false))}/>
  )
  if (editing !== null) return (
    <Screen header={<Header title="Your name" onBack={() => setEditing(null)}/>}
      footer={<Button label="Save" disabled={!editing.trim()} onPress={() => { phone.wallet.setName(editing.trim()); setEditing(null) }}/>}>
      <Text tone="muted" style={{marginTop: 12}}>People nearby see this when you pay them or get paid.</Text>
      <Input value={editing} onChange={setEditing} placeholder="Your name" label="Your name" maxLength={24} autoFocus/>
    </Screen>
  )
  const turnOn = () => void phone.platform.radio.prepare().then(() => setRadio('On and ready'), (reason: Error) => setRadio(reason.message))
  return (
    <Screen tab header={<Header title="Settings"/>}>
      <View style={{backgroundColor: color.surface, borderRadius: radius.card, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16}}>
        <Face name={name} size={60} bold/>
        <View style={{flex: 1}}>
          <Text kind="heading" numberOfLines={1}>{name}</Text>
          <Text kind="metadata" tone="muted">{short(account!)}</Text>
        </View>
        <Button small kind="quiet" label="Edit" onPress={() => setEditing(name)}/>
      </View>
      <Group title="Security">
        <Row left={<Badge icon="ui/lock"/>} title="Change PIN" detail="Asked before every payment" chevron onPress={() => go({name: 'pin'})}/>
        <Row left={<Badge icon="ui/hand"/>} title={phone.hasPalm ? 'Teach my palm again' : 'Teach my palm'} detail={phone.hasPalm ? 'Saved on this phone' : 'Needed before you can pay'}
          chevron onPress={() => go({name: 'enroll'})}/>
        {phone.hasPalm && <Row left={<Badge icon="ui/failed"/>} title="Remove my palm" detail="Deletes it from this phone" chevron onPress={() => setRemoving(true)}/>}
      </Group>
      <Group title="Connections">
        <Row left={<WalletLogo kind={kind}/>} title="Wallet" detail={walletName[kind]} chevron onPress={() => go({name: 'connect'})}/>
        <Row left={<Badge icon="ui/bluetooth"/>} title="Bluetooth" detail={radio ?? 'Airclasp turns it on when you pay'} chevron onPress={turnOn}/>
      </Group>
      <Group title="About">
        <Row left={<Badge icon="ui/help"/>} title="How Airclasp works" chevron onPress={() => go({name: 'how'})}/>
        <Row left={<Badge icon="ui/open"/>} title="The contract on Stellar" detail={short(deployment.contract)} chevron
          onPress={() => openLink(`${deployment.explorerUrl}/contract/${deployment.contract}`)}/>
      </Group>
      {task.error && <Notice>{task.error}</Notice>}
      <Text kind="metadata" tone="muted" style={{marginTop: 24, marginHorizontal: 4}}>
        Airclasp 0.2 runs on Stellar’s test network with test money only. The palm check is experimental, so your PIN always comes first.
      </Text>
    </Screen>
  )
}

const STEPS = [
  ['Set money aside', 'While you have internet, move some USDC from your wallet into your offline balance. Stellar locks it so it can’t be spent twice.'],
  ['Find each other', 'One person presses Receive, the other presses Send. The phones talk over Bluetooth, with no internet on either one.'],
  ['Approve and pick it up', 'Type your PIN, show your palm and close your hand. The payment is now in your hand.'],
  ['Drop it on their phone', 'Hold your fist over the other phone and open it. Their phone gets a signed payment it can prove.'],
  ['It settles', 'As soon as the person you paid has internet, their phone hands the payment to Stellar and the USDC arrives in their wallet.'],
] as const

export function HowItWorks() {
  const {back} = useApp()
  return (
    <Screen header={<Header title="How it works" onBack={back}/>}>
      <View style={{gap: 26, marginTop: 18}}>
        {STEPS.map(([title, detail], i) => (
          <View key={title} style={{flexDirection: 'row', gap: 16}}>
            <Text kind="hero" tone="copper" style={{width: 34}}>{i + 1}</Text>
            <View style={{flex: 1, paddingTop: 8}}>
              <Text kind="heading">{title}</Text>
              <Text tone="muted" style={{marginTop: 4}}>{detail}</Text>
            </View>
          </View>
        ))}
      </View>
      <Notice calm>Until it settles, an offline payment is a signed promise. If someone cheats with a copied phone, the contract pays only what was really locked and records the rest against them.</Notice>
    </Screen>
  )
}
