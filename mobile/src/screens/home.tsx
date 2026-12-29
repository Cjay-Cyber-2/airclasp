import {View} from 'react-native'
import {formatUnits, type WalletState} from '../core/wallet.ts'
import {HandSign} from '../ui/hand.tsx'
import {Creases} from '../ui/motion.tsx'
import {Badge, Button, Notice, Row, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp, useNow, useOnline, useSync, useWallet, type Route} from './context.ts'
import {ago, day, dayName, incomingStatus, outgoingStatus, time} from './words.ts'

export function Home() {
  const {phone, go} = useApp()
  const wallet = useWallet()
  const now = useNow()
  const available = phone.wallet.available(now)
  const pending = phone.wallet.pendingIn()
  const {reserve} = wallet
  const open = reserve && !reserve.closed
  const {busy} = useSync()
  const first = !wallet.incoming.length && !wallet.outgoing.length
  return (
    <Screen tab header={
      <View style={{paddingHorizontal: 20, paddingBottom: 10, minHeight: 56, flexDirection: 'row', alignItems: 'center'}}>
        <Text kind="heading" style={{flex: 1}} numberOfLines={1}>Hi, {wallet.name}</Text>
        <Connection/>
      </View>}>
      <View style={{backgroundColor: color.copper, borderRadius: radius.card, overflow: 'hidden', padding: 22, minHeight: 236}}>
        <View style={{position: 'absolute', right: -52, top: -40}}><Creases size={230} tint={color.copperDeep} mood={busy ? 'loop' : 'rest'}/></View>
        <Text tone="obsidian" weight="semibold">Ready to pay offline</Text>
        <Text kind="balance" tone="obsidian" numberOfLines={1} style={{marginTop: 4}}>
          {formatUnits(available)}<Text kind="heading" tone="obsidian"> USDC</Text>
        </Text>
        <Text kind="metadata" tone="obsidian">
          {open ? `Works without signal until ${day(reserve.expiresAt)}` : 'Set some aside while you are online'}
        </Text>
        <View style={{flex: 1, minHeight: 20}}/>
        <Button kind="dark" icon="ui/add" label="Set money aside" onPress={() => go({name: open && now >= reserve.expiresAt * 1000 ? 'reserve' : 'fund'})}/>
      </View>
      <View style={{flexDirection: 'row', gap: 12, marginTop: 12}}>
        <Button label="Send" icon="ui/send" kind="light" style={{flex: 1, minHeight: 66}}
          onPress={() => go(!available ? {name: 'fund'} : phone.hasPalm ? {name: 'send'} : {name: 'enroll', then: 'send'})}/>
        <Button label="Receive" icon="ui/receive" kind="light" style={{flex: 1, minHeight: 66}} onPress={() => go({name: 'receive'})}/>
      </View>
      <SyncStrip now={now}/>
      {pending > 0n && <View style={{backgroundColor: color.copperSoft, borderRadius: radius.row, marginTop: 12}}>
        <Row left={<Badge icon="ui/pending"/>} title={`${formatUnits(pending)} USDC on its way`} detail="Settles by itself when you have internet"/>
      </View>}
      <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 28, marginBottom: 6}}>
        <Text kind="heading" style={{flex: 1}}>{first ? 'Your first payment' : 'Latest'}</Text>
        {first && <Button small kind="quiet" label="How it works" onPress={() => go({name: 'how'})}/>}
        {wallet.incoming.length + wallet.outgoing.length > 3 && <Button small kind="quiet" label="See all" onPress={() => go({name: 'activity'})}/>}
      </View>
      {first ? <FirstSteps/> : <Payments wallet={wallet} limit={3} now={now}/>}
    </Screen>
  )
}

const STEPS = [
  {pose: 'fist', title: 'Close', detail: 'over yours'},
  {pose: 'open', title: 'Open', detail: 'over theirs'},
  {pose: null, title: 'Settled', detail: 'once online'},
] as const

/** Shown until there is a payment to list. */
function FirstSteps() {
  return (
    <View style={{flexDirection: 'row', gap: 10}}>
      {STEPS.map(({pose, title, detail}, i) => (
        <View key={title} accessible style={{flex: 1, borderRadius: radius.row, paddingVertical: 16, paddingHorizontal: 6, alignItems: 'center', backgroundColor: i === 2 ? color.cream : color.surface}}>
          {pose ? <HandSign pose={pose} size={66} tint={color.copper} shade={color.surface}/>
            : <View style={{height: 66, justifyContent: 'center'}}><Creases size={42} tint={color.obsidian} mood="rest"/></View>}
          <Text weight="semibold" tone={i === 2 ? 'obsidian' : 'cream'} style={{marginTop: 8}}>{title}</Text>
          <Text kind="metadata" tone={i === 2 ? 'obsidian' : 'muted'} style={{textAlign: 'center'}}>{detail}</Text>
        </View>
      ))}
    </View>
  )
}

function Connection() {
  const online = useOnline()
  return (
    <View accessible accessibilityLabel={online ? 'This phone is online' : 'This phone is offline'}
      style={{flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: color.surface, borderRadius: radius.pill, paddingHorizontal: 14, height: 36}}>
      <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: online ? color.good : color.copper}}/>
      <Text kind="metadata" weight="semibold">{online ? 'Online' : 'Offline'}</Text>
    </View>
  )
}

function SyncStrip({now}: {now: number}) {
  const {syncedAtMs} = useWallet()
  const online = useOnline()
  const {busy, error, now: sync} = useSync()
  return (
    <>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.surface, borderRadius: radius.row, marginTop: 12, paddingVertical: 12, paddingLeft: 18, paddingRight: 12}}>
        <View style={{flex: 1}}>
          <Text weight="semibold" numberOfLines={1}>{busy ? 'Checking Stellar' : online ? 'Up to date' : 'Paying still works'}</Text>
          <Text kind="metadata" tone="muted">Last synced: {ago(syncedAtMs, now)}</Text>
        </View>
        <Button small icon="ui/sync" label="Sync now" busy={busy} disabled={!online} onPress={sync}/>
      </View>
      {error && online && <Notice>{error}</Notice>}
    </>
  )
}

export type Way = 'all' | 'in' | 'out'
type Entry = {id: string; atMs: number; name: string; amount: string; way: 'in' | 'out'; status: string; state: 'done' | 'waiting' | 'problem'; route: Route}

export function entries(wallet: WalletState, way: Way = 'all'): Entry[] {
  const incoming = way === 'out' ? [] : wallet.incoming.map((payment): Entry => ({
    id: payment.paymentId, atMs: payment.createdAtMs, name: payment.name, amount: payment.amount, way: 'in',
    status: incomingStatus[payment.status], state: payment.status === 'settled' ? 'done' : payment.status === 'pending' ? 'waiting' : 'problem',
    route: {name: 'receipt', direction: 'in', id: payment.paymentId},
  }))
  const outgoing = way === 'in' ? [] : wallet.outgoing.map((payment): Entry => ({
    id: payment.paymentId, atMs: payment.createdAtMs, name: payment.name, amount: payment.amount, way: 'out',
    status: outgoingStatus(payment), state: payment.settled ? 'done' : payment.delivery === 'delivered' ? 'waiting' : 'problem',
    route: {name: 'receipt', direction: 'out', id: payment.paymentId},
  }))
  return [...incoming, ...outgoing].sort((a, b) => b.atMs - a.atMs)
}

export function Payments({wallet, limit, way, now}: {wallet: WalletState; limit?: number; way?: Way; now: number}) {
  const {go} = useApp()
  const list = entries(wallet, way).slice(0, limit)
  if (!list.length) return (
    <View style={{backgroundColor: color.surface, borderRadius: radius.card, padding: 24, gap: 6}}>
      <Text weight="semibold">No payments yet</Text>
      <Text kind="metadata" tone="muted">Ask someone nearby to open Airclasp, then press Receive on one phone and Send on the other.</Text>
    </View>
  )
  const days = [...new Set(list.map(entry => dayName(entry.atMs, now)))]
  return days.map(name => (
    <View key={name} style={{marginBottom: 14}}>
      <Text kind="metadata" tone="muted" weight="semibold" style={{marginBottom: 8, marginLeft: 4}}>{name}</Text>
      <View style={{backgroundColor: color.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 6}}>
        {list.filter(entry => dayName(entry.atMs, now) === name).map(({id, way, state, name, status, amount, atMs, route}) => (
          <Row key={id} title={name} detail={status} end={`${way === 'in' ? '+' : '-'}${formatUnits(amount)}`} endDetail={time(atMs)}
            endTone={state === 'problem' ? 'muted' : way === 'in' ? 'good' : 'cream'} onPress={() => go(route)}
            left={<Badge icon={state === 'problem' ? 'ui/failed' : way === 'in' ? 'ui/receive' : 'ui/send'}
              tint={way === 'in' && state !== 'problem' ? color.good : color.copper} back={way === 'in' && state !== 'problem' ? color.goodSoft : color.copperSoft}/>}/>
        ))}
      </View>
    </View>
  ))
}
