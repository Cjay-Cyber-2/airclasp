import {View} from 'react-native'
import {suffix} from '../app/phone.ts'
import {formatUnits} from '../core/wallet.ts'
import {Creases} from '../ui/motion.tsx'
import {Art, Button, Card, Fact, Header, Notice, Screen, Text} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import {useApp, useOnline, useSync, useWallet} from './context.ts'
import {clock, incomingStatus, outgoingStatus, reference} from './words.ts'

export function Receipt({direction, id}: {direction: 'in' | 'out'; id: string}) {
  const {phone, back, openLink} = useApp()
  const wallet = useWallet()
  const online = useOnline()
  const sync = useSync()
  const incoming = wallet.incoming.find(payment => payment.paymentId === id)
  const outgoing = wallet.outgoing.find(payment => payment.paymentId === id)
  const payment = direction === 'in' ? incoming : outgoing
  if (!payment) return <Screen header={<Header title="Receipt" onBack={back}/>}><Text>This payment is not on this phone.</Text></Screen>

  const {name} = payment
  const settled = direction === 'in' ? incoming!.status === 'settled' : outgoing!.settled
  const failed = direction === 'in' && (incoming!.status === 'overdrawn' || incoming!.status === 'expired')
  const status = direction === 'in' ? incomingStatus[incoming!.status] : outgoingStatus(outgoing!)
  const tx = direction === 'in' ? incoming!.tx : outgoing!.settledTx
  const unsure = direction === 'out' && !settled && outgoing!.delivery !== 'delivered'
  return (
    <Screen refresh={sync} header={<Header title="Receipt" onBack={back}/>}
      footer={tx
        ? <Button label="View on Stellar" icon="ui/open" onPress={() => openLink(phone.chain.txUrl(tx))}/>
        : !settled && !failed && <Button label={online ? 'Settle now' : 'Waiting for internet'} icon="ui/sync" disabled={!online} busy={sync.busy} onPress={sync.now}/>}>
      <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 16, marginBottom: 20}}>
        <View style={{flex: 1}}>
          <Text tone="muted">{direction === 'in' ? `From ${name}` : `To ${name}`}</Text>
          <Text kind="balance" numberOfLines={1} tone={direction === 'in' && !failed ? 'good' : 'cream'}>
            {formatUnits(payment.amount)}<Text kind="heading"> USDC</Text>
          </Text>
        </View>
        <Creases size={76} mood={settled ? 'clasp' : failed || unsure ? 'apart' : online ? 'loop' : 'rest'} tint={failed ? color.muted : color.copper}/>
      </View>
      <Card style={{paddingBottom: 4}}>
        <Stage done title={direction === 'in' ? `${name} approved it` : 'You approved it'} detail="With a PIN and a matching palm"/>
        <Stage done={!unsure} title={unsure ? `${name}’s phone never confirmed it` : 'Handed over without internet'} detail={clock(payment.createdAtMs)}/>
        <Stage last done={settled} title={settled || failed ? status : 'Waiting to settle'} detail={settled ? direction === 'in' ? 'The money is in your wallet' : `The money is in ${name}’s wallet`
          : failed ? 'No money moved' : direction === 'in' ? online ? 'Settling on Stellar now' : 'Your phone settles it when it has internet' : `${name}’s phone settles it when it has internet`}/>
      </Card>
      <View style={{height: 12}}/>
      <Card>
        <Fact name="Account" value={`Ends in ${suffix(direction === 'in' ? incoming!.from : outgoing!.to)}`}/>
        <Fact name="Reference" value={reference(payment.paymentId)}/>
        {direction === 'in' && incoming!.simulatedHand && <Fact name="Hand" value="Simulated"/>}
        <Fact name="Network" value="Stellar test network"/>
      </Card>
      {sync.error && online && !settled && <Notice>{sync.error}</Notice>}
      {direction === 'in' && incoming!.note && !settled && <Notice>{incoming!.note}</Notice>}
      {unsure && <Notice>It may still have arrived, so don’t pay twice. Sync later to find out.</Notice>}
    </Screen>
  )
}

function Stage({title, detail, done, last}: {title: string; detail: string; done?: boolean; last?: boolean}) {
  return (
    <View style={{flexDirection: 'row', gap: 14}}>
      <View style={{alignItems: 'center'}}>
        <View style={{width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? color.copper : color.surface, borderWidth: done ? 0 : 2, borderColor: color.muted}}>
          {done && <Art name="ui/check" width={18} tint={color.obsidian}/>}
        </View>
        {!last && <View style={{width: 2, flex: 1, minHeight: 18, backgroundColor: done ? color.copper : color.raised}}/>}
      </View>
      <View style={{flex: 1, paddingBottom: 18}}>
        <Text weight="semibold" announce={last}>{title}</Text>
        <Text kind="metadata" tone="muted">{detail}</Text>
      </View>
    </View>
  )
}
