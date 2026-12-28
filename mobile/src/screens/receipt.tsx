import {suffix} from '../app/phone.ts'
import {formatUnits} from '../core/wallet.ts'
import {Art, Button, Card, Fact, Header, Notice, Screen, Text} from '../ui/parts.tsx'
import {useApp, useOnline, useTask, useWallet} from './context.ts'
import {clock, incomingStatus, outgoingStatus, reference} from './words.ts'

export function Receipt({direction, id}: {direction: 'in' | 'out'; id: string}) {
  const {phone, go, openLink} = useApp()
  const wallet = useWallet()
  const online = useOnline()
  const task = useTask()
  const back = () => go({name: 'home'})
  const incoming = wallet.incoming.find(payment => payment.paymentId === id)
  const outgoing = wallet.outgoing.find(payment => payment.paymentId === id)
  const payment = direction === 'in' ? incoming : outgoing
  if (!payment) return <Screen header={<Header title="Receipt" onBack={back}/>}><Text>This payment is not on this phone.</Text></Screen>

  const settled = direction === 'in' ? incoming!.status === 'settled' : outgoing!.settled
  const failed = direction === 'in' && (incoming!.status === 'overdrawn' || incoming!.status === 'expired')
  const status = direction === 'in' ? incomingStatus[incoming!.status] : outgoingStatus(outgoing!)
  const tx = direction === 'in' ? incoming!.tx : outgoing!.settledTx
  const unsure = direction === 'out' && !settled && outgoing!.delivery !== 'delivered'
  const settle = () => void task.run(() => direction === 'in' ? phone.sync() : phone.deliver(id))
  return (
    <Screen center header={<Header title={settled ? 'Receipt' : 'Offline receipt'} onBack={back}/>}
      footer={tx
        ? <Button label="View transaction" onPress={() => openLink(phone.chain.txUrl(tx))}/>
        : settled || failed ? <Button label="Done" onPress={back}/>
        : <Button label={online ? 'Settle now' : 'Settles when online'} disabled={!online} busy={task.busy} onPress={settle}/>}>
      <Art width={190} name={settled ? 'illustrations/settled' : failed ? 'illustrations/failed' : 'illustrations/pending'}/>
      <Text kind="title" style={{fontSize: 32, marginTop: 8}}>{formatUnits(payment.amount)} USDC</Text>
      <Text tone="copper" announce style={{marginBottom: 20, marginTop: 4}}>{status}</Text>
      <Card>
        <Fact name={direction === 'in' ? 'From' : 'To'} value={direction === 'in'
          ? `${payment.name} · ${suffix(incoming!.from)}` : `${payment.name} · ${suffix(outgoing!.to)}`}/>
        <Fact name="Time" value={clock(payment.createdAtMs)}/>
        <Fact name="Reference" value={reference(payment.paymentId)}/>
        {direction === 'in' && incoming!.simulatedHand && <Fact name="Hand" value="Simulated"/>}
      </Card>
      {task.error && <Notice>{task.error}</Notice>}
      {direction === 'in' && incoming!.note && !settled && <Notice>{incoming!.note}</Notice>}
      {unsure && <Notice>{payment.name}’s phone never confirmed this. The money stays set aside. Going online settles it safely, and it can only ever pay {payment.name}.</Notice>}
      {!settled && !failed && !unsure && <>
        <Text kind="metadata" center style={{marginTop: 20}}>{direction === 'in' ? 'Funds may fail to settle.' : 'Your reserve already shows this as spent.'}</Text>
        {direction === 'in' && <Text kind="metadata" tone="muted" center>You can spend them once confirmed.</Text>}
      </>}
    </Screen>
  )
}
