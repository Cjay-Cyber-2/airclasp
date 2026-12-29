import * as Clipboard from 'expo-clipboard'
import {useState} from 'react'
import {View} from 'react-native'
import {suffix} from '../app/phone.ts'
import type {WalletKind} from '../core/wallet.ts'
import {formatUnits} from '../core/wallet.ts'
import metamask from '../../../assets/wallets/metamask.png'
import phantom from '../../../assets/wallets/phantom.png'
import solflare from '../../../assets/wallets/solflare.png'
import varial from '../../../assets/wallets/varial.png'
import {Badge, Button, Group, Header, Moment, Notice, Row, Screen, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp, useNow, useOnline, useTask, useWallet} from './context.ts'
import {day, short, walletName} from './words.ts'

export function WalletLogo({kind, size}: {kind: WalletKind; size?: number}) {
  if (kind === 'freighter') return <Badge picture={varial} size={size} back={color.obsidian}/>
  return <Badge icon={kind === 'other' ? 'ui/wallet' : 'brand/mark'} size={size} back={color.obsidian}/>
}

export function WalletPage() {
  const {phone, go, openLink} = useApp()
  const wallet = useWallet()
  const now = useNow()
  const [copied, setCopied] = useState(false)
  const held = BigInt(wallet.walletBalance ?? '0')
  const aside = phone.wallet.available(now)
  const share = held + aside > 0n ? Number(aside * 1000n / (held + aside)) / 10 : 0
  const {reserve} = wallet
  return (
    <Screen tab header={<Header title="Wallet"/>}>
      <View style={{backgroundColor: color.surface, borderRadius: radius.card, padding: 22}}>
        <Text tone="muted">All your money</Text>
        <Text kind="balance" numberOfLines={1} style={{marginTop: 2}}>{formatUnits(held + aside)}<Text kind="heading"> USDC</Text></Text>
        <View style={{flexDirection: 'row', height: 14, gap: 4, marginTop: 18, marginBottom: 14}}>
          {share > 0 && <View style={{flexGrow: Math.max(share, 4), flexBasis: 0, borderRadius: 7, backgroundColor: color.copper}}/>}
          {share < 100 && <View style={{flexGrow: Math.max(100 - share, 4), flexBasis: 0, borderRadius: 7, backgroundColor: held > 0n ? color.cream : color.raised}}/>}
        </View>
        <Slice tint={color.copper} label="Ready to pay offline" amount={formatUnits(aside)}/>
        <Slice tint={color.cream} label="In your wallet, online" amount={formatUnits(held)}/>
      </View>
      <View style={{flexDirection: 'row', gap: 10, marginTop: 12}}>
        <Button label="Set aside" icon="ui/hand" style={{flex: 1, paddingHorizontal: 10}} onPress={() => go({name: 'fund'})}/>
        <Button label="Add money" icon="ui/add" kind="light" style={{flex: 1, paddingHorizontal: 10}} onPress={() => go({name: 'topup'})}/>
      </View>
      <Group title="Connected wallet">
        <Row left={<WalletLogo kind={wallet.kind}/>} title={walletName[wallet.kind]} detail={`${short(wallet.account!)} · Test network`}/>
        <View style={{flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingBottom: 12, paddingTop: 4}}>
          <Button small kind="quiet" icon={copied ? 'ui/check' : 'ui/copy'} label={copied ? 'Copied' : 'Copy'} style={{flex: 1}}
            onPress={() => void Clipboard.setStringAsync(wallet.account!).then(() => setCopied(true))}/>
          <Button small kind="quiet" icon="ui/wallet" label="Change" style={{flex: 1}} onPress={() => go({name: 'connect'})}/>
        </View>
      </Group>
      <Group title="More">
        <Row left={<Badge icon="ui/lock"/>} title="Money set aside" detail={reserve && !reserve.closed ? `Works offline until ${day(reserve.expiresAt)}` : 'Nothing set aside yet'} chevron onPress={() => go({name: 'reserve'})}/>
        <Row left={<Badge icon="ui/send"/>} title="Send online" detail="To any Stellar address" chevron onPress={() => go({name: 'send-online'})}/>
        <Row left={<Badge icon="ui/open"/>} title="See it on Stellar" detail="Your public account page" chevron onPress={() => openLink(phone.chain.accountUrl(wallet.account!))}/>
        <Row left={<Badge icon="brand/mark"/>} title="Test XLM" detail="Pays Stellar’s tiny fees" end={formatUnits(wallet.xlmBalance ?? '0')}/>
      </Group>
    </Screen>
  )
}

function Slice({tint, label, amount}: {tint: string; label: string; amount: string}) {
  return (
    <View style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5}}>
      <View style={{width: 10, height: 10, borderRadius: 5, backgroundColor: tint}}/>
      <Text kind="metadata" style={{flex: 1}}>{label}</Text>
      <Text kind="metadata" weight="semibold">{amount}</Text>
    </View>
  )
}

const WALLETS: {kind: WalletKind; title: string; detail: string}[] = [
  {kind: 'freighter', title: 'Varial (Freighter)', detail: 'Opens the Varial app you already have'},
  {kind: 'other', title: 'Another wallet', detail: 'Pick from the wallet apps on this phone'},
  {kind: 'airclasp', title: 'Airclasp wallet', detail: 'A new test wallet on this phone, ready in seconds'},
]

/** Shown so people see where their wallet stands. MetaMask has Stellar, but only with real money. */
const NOT_YET: {title: string; picture: number; reason: string}[] = [
  {title: 'MetaMask', picture: metamask, reason: 'MetaMask doesn’t support Stellar’s test network, so it can’t be used here yet. Choose Varial.'},
  {title: 'Phantom', picture: phantom, reason: 'Phantom doesn’t support Stellar. Choose Varial.'},
  {title: 'Solflare', picture: solflare, reason: 'Solflare is for Solana and doesn’t support Stellar. Choose Varial.'},
]

/** Pick the wallet that holds the money. Used when setting up, and again to change it. */
export function ConnectWallet({onBack, onDone}: {onBack?: () => void; onDone: () => void}) {
  const {phone} = useApp()
  const {account, kind} = useWallet()
  const online = useOnline()
  const task = useTask()
  const [step, setStep] = useState('')
  const [choice, setChoice] = useState<WalletKind | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  if (task.busy) return <Moment title={choice === 'airclasp' ? 'Making your wallet' : 'Connecting your wallet'} detail={step}/>
  const connect = (next: WalletKind) => {
    setChoice(next)
    setStep('')
    setRefused(null)
    void task.run(() => phone.connect(next, setStep)).then(ok => { if (ok) onDone() })
  }
  return (
    <Screen header={<Header onBack={onBack}/>}>
      <Text kind="title" style={{marginTop: 12}}>Connect a wallet</Text>
      <Text tone="muted" style={{marginTop: 8}}>Your money stays in it until you set some aside for offline payments. You can change it later.</Text>
      <View style={{gap: 12, marginTop: 28}}>
        {WALLETS.filter(({kind: which}) => which !== 'other' || ('anyWallet' in phone.platform.freighter && phone.platform.freighter.anyWallet)).map(({kind: which, title, detail}) => (
          <View key={which} style={{backgroundColor: color.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 6}}>
            <Row left={<WalletLogo kind={which} size={52}/>} title={title} chevron
              detail={which === 'freighter' && 'unavailable' in phone.platform.freighter ? 'Now called Varial. Not ready in this phone build yet' : detail}
              end={account && kind === which ? 'In use' : undefined} endTone="copper" onPress={() => connect(which)}/>
          </View>
        ))}
        <View style={{backgroundColor: color.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 6}}>
          {NOT_YET.map(({title, picture, reason}) => (
            <View key={title}>
              <Row left={<Badge picture={picture} size={44} back={color.raised}/>} title={title} onPress={() => setRefused(refused === title ? null : title)}/>
              {refused === title && <Text kind="metadata" tone="copper" announce style={{paddingHorizontal: 16, paddingBottom: 14}}>{reason}</Text>}
            </View>
          ))}
        </View>
      </View>
      {!online && <Notice>Connecting a wallet needs the internet.</Notice>}
      {task.error && <Notice>{task.error}</Notice>}
      <Text kind="metadata" tone="muted" style={{marginTop: 24}}>
        In your wallet, switch to Stellar’s Test Net first. Airclasp never asks for your recovery phrase.
      </Text>
      {account && <Text kind="metadata" tone="muted" style={{marginTop: 12}}>
        Money you set aside from the account ending {suffix(account)} stays there. Connect that account again to use it.
      </Text>}
    </Screen>
  )
}
