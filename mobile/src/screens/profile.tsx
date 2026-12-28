import {useState} from 'react'
import {Text as NativeText, View} from 'react-native'
import {Art, Button, Card, Fact, Header, Notice, Screen, Text} from '../ui/parts.tsx'
import {color, font} from '../ui/theme.ts'
import {useApp, useTask, useWallet} from './context.ts'

export function Profile() {
  const {phone, go} = useApp()
  const {account, name} = useWallet()
  const [enrolled, setEnrolled] = useState(phone.hasPalm)
  const [confirm, setConfirm] = useState(false)
  const task = useTask()
  return (
    <Screen center header={<Header title="My wallet" onBack={() => go({name: 'home'})}/>}>
      <View style={{alignItems: 'center', marginVertical: 18, gap: 8}}>
        <Art name="brand/glass" width={108}/>
        <Text kind="title" weight="semibold">{name}</Text>
        <Text kind="metadata" tone="copper">STELLAR TESTNET</Text>
      </View>
      <Card>
        <Text kind="metadata" tone="muted">Public account · hold to copy</Text>
        <NativeText selectable style={{fontFamily:font.medium, fontSize:15, color:color.cream, lineHeight:23, marginVertical:10}}>
          {account}
        </NativeText>
        <Text kind="metadata" tone="muted">Use this address in the Freighter funding page. After confirmation, sync here and add funds to your reserve.</Text>
        <Fact name="Palm"  value={enrolled ? 'Enrolled' : 'None saved'}/>
      </Card>
      <Text kind="metadata" tone="muted" style={{marginVertical:20}}>
        The palm check is experimental. Only use test funds with people you trust. Removing your palm keeps your reserve and history. You’ll need to enroll again before paying.
      </Text>
      {task.error && <Notice>{task.error}</Notice>}
      {enrolled && <View style={{alignSelf:'stretch', gap: 8}}>
        {confirm && <Notice>Remove the hand saved on this device?</Notice>}
        <Button kind="quiet" label={confirm ? 'Unlock to remove' : 'Remove saved palm'} busy={task.busy}
          onPress={() => {
            if (!confirm) return setConfirm(true)
            void task.run(() => phone.forgetPalm()).then(ok => { if (ok) setEnrolled(false) })
          }}/>
        {confirm && <Button label="Keep palm" kind="plain" disabled={task.busy} onPress={() => setConfirm(false)}/>}
      </View>}
    </Screen>
  )
}
