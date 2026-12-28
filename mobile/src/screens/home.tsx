import {View} from 'react-native'
import {formatUnits, type WalletState} from '../core/wallet.ts'
import {Art, Button, Card, Fact, Header, IconButton, Notice, Row, Screen, Text, type ArtName} from '../ui/parts.tsx'
import {useApp, useNow, useOnline, useWallet, type Route} from './context.ts'
import {ago, incomingStatus, outgoingStatus} from './words.ts'

export function Home({syncing, syncError, onSync}: {syncing: boolean; syncError: string | null; onSync: () => void}) {
  const {phone, go} = useApp()
  const wallet = useWallet()
  const online = useOnline()
  const now = useNow()
  const available = phone.wallet.available(now)
  const pay = () => go(!available ? {name: 'reserve'} : phone.hasPalm ? {name: 'send'} : {name: 'enroll'})
  return (
    <Screen header={<Header right={<View style={{flexDirection: 'row'}}>
      <IconButton name="ui/history" label="All activity" onPress={() => go({name: 'history'})}/>
      <IconButton name="ui/person" label="My wallet" onPress={() => go({name: 'profile'})}/>
    </View>}/>}>
      <Card style={{marginTop: 16, paddingVertical: 16}}>
        <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
          <View style={{flex: 1}}>
            <Text kind="metadata" style={{fontSize: 15}}>Offline reserve</Text>
            <View style={{flexDirection: 'row', alignItems: 'baseline', gap: 10}}>
              <Text kind="balance" numberOfLines={1} style={{flexShrink: 1, fontSize: 46}}>{formatUnits(available)}</Text>
              <Text kind="metadata" tone="copper">USDC</Text>
            </View>
          </View>
          <Art name="brand/glass" width={76}/>
        </View>
        <Fact name="In your account" value={`${formatUnits(wallet.walletBalance ?? '0')} USDC`}/>
        <Fact name="Pending in" value={`${formatUnits(phone.wallet.pendingIn())} USDC`}/>
        <Fact name={online ? 'Last sync' : 'Offline · last sync'} value={syncing ? 'Syncing' : ago(wallet.syncedAtMs, now)}/>
      </Card>
      <View style={{flexDirection: 'row', gap: 10, marginTop: 16}}>
        <Button label="Send" icon="ui/send" style={{flex: 1}} onPress={pay}/>
        <Button label="Receive" icon="ui/receive" kind="quiet" style={{flex: 1}} onPress={() => go({name: 'receive'})}/>
      </View>
      <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
        <Button label="Reserve" kind="plain" style={{flex: 1}} onPress={() => go({name: 'reserve'})}/>
        <Button label="Sync now" kind="plain" busy={syncing} disabled={!online} style={{flex: 1}} onPress={onSync}/>
      </View>
      {syncError && online && <Notice>{syncError}</Notice>}
      <Text kind="title" style={{fontSize: 21, marginTop: 16, marginBottom: 4}}>Activity</Text>
      <Activity wallet={wallet} limit={4} go={go}/>
    </Screen>
  )
}

export function History() {
  const {go} = useApp()
  return (
    <Screen header={<Header title="Activity" onBack={() => go({name: 'home'})}/>}>
      <Activity wallet={useWallet()} go={go}/>
    </Screen>
  )
}

type Entry = {id: string; atMs: number; icon: ArtName; title: string; detail: string; end: string; route: Route}

function Activity({wallet, limit, go}: {wallet: WalletState; limit?: number; go: (route: Route) => void}) {
  const entries: Entry[] = [
    ...wallet.incoming.map(payment => ({
      id: payment.paymentId, atMs: payment.createdAtMs, title: payment.name, detail: incomingStatus[payment.status],
      icon: payment.status === 'settled' ? 'ui/check' : payment.status === 'pending' ? 'ui/pending' : 'ui/failed',
      end: `+${formatUnits(payment.amount)}`, route: {name: 'receipt', direction: 'in', id: payment.paymentId},
    } as const)),
    ...wallet.outgoing.map(payment => ({
      id: payment.paymentId, atMs: payment.createdAtMs, title: payment.name, detail: outgoingStatus(payment),
      icon: payment.settled ? 'ui/check' : payment.delivery === 'delivered' ? 'ui/pending' : 'ui/failed',
      end: `-${formatUnits(payment.amount)}`, route: {name: 'receipt', direction: 'out', id: payment.paymentId},
    } as const)),
  ].sort((a, b) => b.atMs - a.atMs)
  if (!entries.length) return (
    <View style={{alignItems: 'center', paddingVertical: 12}}>
      <Art name="illustrations/empty-history" width={140}/>
      <Text kind="metadata" tone="muted" center>Your payments will appear here.</Text>
    </View>
  )
  return entries.slice(0, limit).map(({id, route, atMs, ...row}) => <Row key={id} {...row} onPress={() => go(route)}/>)
}
