import {toHex} from '../core/bytes.ts'
import {getNetworkDetails, requestAccess, signTransaction} from '@stellar/freighter-api'
import {Networks, rpc, TransactionBuilder} from '@stellar/stellar-sdk'
import {useState} from 'react'
import {ScrollView, TextInput, View} from 'react-native'
import {fundingPlan} from '../chain/funding.ts'
import deployment from '../deployment.json'
import {Button, Card, Fact, Notice, Text} from '../ui/parts.tsx'
import {MotionSetting} from '../ui/motion.tsx'
import {color, font} from '../ui/theme.ts'
import {useTask} from './context.ts'

async function verifyNetwork() {
  const result = await getNetworkDetails()
  if (result.error || result.networkPassphrase !== Networks.TESTNET) throw new Error('Select Testnet in Freighter and reconnect.')
}

export function Funding() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('100')
  const [review, setReview] = useState<ReturnType<typeof fundingPlan> | null>(null)
  const [hash, setHash] = useState('')
  const [done, setDone] = useState(false)
  const task = useTask()
  const input = {color:color.cream, fontFamily:font.medium, fontSize:16, borderRadius:18, backgroundColor:color.surface, padding:16}
  const connect = async () => {
    const result = await requestAccess()
    if (result.error || !result.address) throw new Error('Unlock the Freighter extension and allow this page.')
    await verifyNetwork()
    setFrom(result.address)
  }
  const fund = async () => {
    if (!review || hash) return
    await verifyNetwork()
    const server = new rpc.Server(deployment.rpcUrl)
    const tx = review.transaction(await server.getAccount(review.from))
    const signed = await signTransaction(tx.toXDR(), {address:review.from, networkPassphrase:Networks.TESTNET})
    if (signed.error || signed.signerAddress !== review.from || !signed.signedTxXdr) throw new Error('Signing cancelled or wallet changed.')
    const verified = TransactionBuilder.fromXDR(signed.signedTxXdr, Networks.TESTNET)
    const id = toHex(tx.hash())
    if (toHex(verified.hash()) !== id) throw new Error('The payment details changed.')
    setHash(id)
    const res = await server.sendTransaction(verified)
    if (res.status !== 'PENDING' && res.status !== 'DUPLICATE') throw new Error('Stellar did not accept the funding request.')
    const result = await server.pollTransaction(id, {attempts:35, sleepStrategy:()=>1000})
    if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error('Funding unconfirmed. Check the transaction before trying again.')
    setDone(true)
  }
  return <MotionSetting><ScrollView style={{flex:1, backgroundColor:color.obsidian}} contentContainerStyle={{alignItems:'center'}}>
    <View style={{padding:24, maxWidth:510, width:'100%', gap:18, marginTop:32}}>
      <Text tone="copper" weight="semibold">AIRCLASP   /   STELLAR TESTNET</Text>
      <Text kind="title" weight="bold">{done ? 'Funding confirmed' : 'Fund your phone'}</Text>
      <Text tone="muted">{done ? 'On your phone, press Sync now, then Set money aside.' :
        'Swap test XLM from Freighter for Airclasp test USDC. Your phone holds a separate account. Never paste a secret key.'}</Text>
      {!from ? <Button label="Connect Freighter" busy={task.busy} onPress={() => void task.run(connect)}/> :
      !review ? <>
        <Text>Copy the public account from the Wallet page on the phone.</Text>
        <TextInput placeholder="G…" accessibilityLabel="Airclasp public account" placeholderTextColor={color.muted} style={input}
          value={to} autoCorrect={false} onChangeText={v=>setTo(v.trim())}/>
        <Text>Test USDC to receive</Text>
        <TextInput value={amount} accessibilityLabel="Test USDC" style={input} inputMode="numeric" onChangeText={setAmount}/>
        <Button label="Review funding" onPress={()=>void task.run(async()=>setReview(fundingPlan(deployment,from,to,amount)))}/>
      </> : <>
        <Card><Fact name="From" value={from}/><Fact name="To" value={to}/><Fact name="Receive" value={amount+' test USDC'}/>
          <Fact name="Maximum" value={review.sendMax+' test XLM + fee'}/></Card>
        {!hash && <>
          <Text tone="muted">Compare the entire destination with the account on your phone before signing.</Text>
          <Button label="Sign in Freighter" busy={task.busy} onPress={()=>void task.run(fund)}/>
          <Button label="Edit" kind="quiet" disabled={task.busy} onPress={()=>{setReview(null);task.setError(null)}}/>
        </>}
        {!!hash && <Button label={task.busy?'Confirming on Stellar':'Check transaction'} busy={task.busy}
          onPress={()=>window.open(deployment.explorerUrl+'/tx/'+hash,'_blank','noopener')}/>}
      </>}
      {task.error && <Notice>{task.error}</Notice>}
      <Button label="Back to demo" kind="plain" disabled={task.busy} onPress={()=>location.assign('/')}/>
    </View>
  </ScrollView></MotionSetting>
}
