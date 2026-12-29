import {useState} from 'react'
import {Pressable, View} from 'react-native'
import {formatUnits} from '../core/wallet.ts'
import {Header, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useNow, useSync, useWallet} from './context.ts'
import {entries, Payments, type Way} from './home.tsx'

const WAYS: [Way, string][] = [['all', 'All'], ['in', 'Received'], ['out', 'Sent']]

export function Activity() {
  const wallet = useWallet()
  const now = useNow()
  const [way, setWay] = useState<Way>('all')
  const total = (which: 'in' | 'out') => formatUnits(entries(wallet, which).filter(entry => entry.state !== 'problem')
    .reduce((sum, {amount}) => sum + BigInt(amount), 0n))
  return (
    <Screen tab refresh={useSync()} header={<Header title="Activity"/>}>
      <View style={{flexDirection: 'row', gap: 12, marginBottom: 16}}>
        {([['in', 'Received'], ['out', 'Sent']] as const).map(([which, label]) => (
          <View key={which} style={{flex: 1, backgroundColor: color.surface, borderRadius: radius.row, padding: 18}}>
            <Text kind="metadata" tone="muted">{label}</Text>
            <Text kind="heading" tone={which === 'in' ? 'good' : 'cream'} style={{fontSize: 24, lineHeight: 32}} numberOfLines={1}>{total(which)}</Text>
          </View>
        ))}
      </View>
      <View accessibilityRole="tablist" style={{flexDirection: 'row', gap: 8, marginBottom: 20}}>
        {WAYS.map(([key, label]) => (
          <Pressable key={key} accessibilityRole="tab" accessibilityLabel={`Show ${label.toLowerCase()}`} accessibilityState={{selected: key === way}} onPress={() => setWay(key)}
            style={{height: 42, paddingHorizontal: 18, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: key === way ? color.cream : color.surface}}>
            <Text kind="metadata" weight="semibold" tone={key === way ? 'obsidian' : 'cream'}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Payments wallet={wallet} way={way} now={now}/>
    </Screen>
  )
}
