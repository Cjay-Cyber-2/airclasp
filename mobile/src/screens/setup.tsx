import {useState} from 'react'
import {View} from 'react-native'
import {Creases} from '../ui/motion.tsx'
import {HandSign} from '../ui/hand.tsx'
import {Art, Button, Header, Input, Moment, Notice, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp, useTask, useWallet} from './context.ts'
import {HandScan} from './hand-scan.tsx'
import {ChoosePin} from './pin.tsx'
import {ConnectWallet} from './wallet.tsx'

type Step = 'welcome' | 'name' | 'pin' | 'wallet' | 'palm'

/** First run: a name, a PIN, a wallet and, if they like, their palm. */
export function Setup({onStart, onDone}: {onStart: () => void; onDone: () => void}) {
  const {phone} = useApp()
  const wallet = useWallet()
  const [step, setStep] = useState<Step>('welcome')
  const [name, setName] = useState(wallet.name)
  switch (step) {
    case 'welcome': return <Welcome onNext={() => {
      onStart()
      // Someone who used Airclasp before it had a PIN only needs to choose one.
      setStep(wallet.account ? 'pin' : 'name')
    }}/>
    case 'name': {
      const next = () => {
        if (!name.trim()) return
        phone.wallet.setName(name.trim())
        setStep('pin')
      }
      return (
        <Screen header={<Header onBack={() => setStep('welcome')}/>} footer={<Button label="Continue" disabled={!name.trim()} onPress={next}/>}>
          <Text kind="title" style={{marginTop: 12}}>What should people call you?</Text>
          <Text tone="muted" style={{marginTop: 8}}>Your name shows on the other phone when you pay or get paid.</Text>
          <Input value={name} onChange={setName} placeholder="Your name" label="Your name" maxLength={24} autoFocus onDone={next}/>
        </Screen>
      )
    }
    case 'pin': return <ChoosePin onBack={wallet.account ? undefined : () => setStep('name')}
      onChosen={pin => void phone.setPin(pin).then(() => wallet.account ? onDone() : setStep('wallet'))}/>
    case 'wallet': return <ConnectWallet onDone={() => setStep('palm')}/>
    case 'palm': return <Enroll onDone={onDone} onCancel={onDone}/>
  }
}

function Welcome({onNext}: {onNext: () => void}) {
  return (
    <View style={{flex: 1, backgroundColor: color.copper, overflow: 'hidden'}}>
      <View style={{position: 'absolute', right: -130, top: -50}}><Creases size={540} tint={color.copperDeep} mood="loop"/></View>
      <Screen back="transparent" header={<View style={{paddingHorizontal: 20, height: 48, justifyContent: 'center', alignItems: 'flex-start'}}>
        <Art name="brand/airclasp-on-dark" width={132} height={27} tint={color.obsidian} label="Airclasp"/>
      </View>}
        footer={<Button kind="dark" label="Get started" onPress={onNext}/>}>
        <View style={{flex: 1, minHeight: 260}}/>
        <Text kind="hero" tone="obsidian" style={{fontSize: 56, lineHeight: 56, letterSpacing: -2.4}}>Pay with your hand. No signal needed.</Text>
        <Text kind="action" tone="obsidian" style={{marginTop: 16, marginBottom: 12}}>Close your hand over your phone, open it over a friend’s, and the USDC is theirs.</Text>
      </Screen>
    </View>
  )
}

export function Enroll({onDone, onCancel}: {onDone: () => void; onCancel: () => void}) {
  const {phone} = useApp()
  const [reading, setReading] = useState(false)
  const task = useTask()
  if (reading) return (
    <HandScan mode="enroll" detail="Three looks at the same hand" onCancel={onCancel}
      onPalms={palms => {
        setReading(false)
        void task.run(() => phone.enroll(palms)).then(saved => saved && onDone())
      }}/>
  )
  if (task.busy) return <Moment title="Saving your palm"/>
  return (
    <Screen header={<Header onBack={onCancel}/>} footer={<>
      <Button label="Read my palm" onPress={() => setReading(true)}/>
      <Button label="Not now" kind="plain" onPress={onCancel}/>
    </>}>
      <View style={{backgroundColor: color.surface, borderRadius: radius.card, alignItems: 'center', paddingTop: 24, marginTop: 8}}>
        <HandSign pose="open" size={250}/>
      </View>
      <Text kind="title" style={{marginTop: 28}}>Teach it your palm</Text>
      <Text tone="muted" style={{marginTop: 10}}>
        The lines on your palm become a code that is locked on this phone. No picture is kept. You do this once, before your first payment.
      </Text>
      <Text tone="muted" style={{marginTop: 10}}>
        Use a clean, dry, bare hand. Water, dirt, henna or ink can hide the lines. If your palm changes, teach it again in Settings.
      </Text>
      {task.error && <Notice>{task.error}</Notice>}
    </Screen>
  )
}
