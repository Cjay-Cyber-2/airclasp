// Connects the phone app's Freighter code to a stand-in wallet over the real WalletConnect network, with our project ID.
//   node e2e/walletconnect.ts
import assert from 'node:assert/strict'
import {freighterPhone, reachableRelay, startWalletConnect} from '../src/app/freighter-phone.ts'
import {signText} from '../src/core/request.ts'
import {toHex} from '../src/core/bytes.ts'
import walletconnect from '../src/walletconnect.json' with {type: 'json'}
import {pairingIn, standInWallet} from './stand-in-wallet.ts'
import {Account, BASE_FEE, Networks, Operation, TransactionBuilder} from '@stellar/stellar-sdk'

const late = setTimeout(() => { console.error('No answer from WalletConnect in 90 seconds'); process.exit(1) }, 90_000)
console.log('Reachable:', (await reachableRelay())?.host)
const wallet = await standInWallet()
const app = freighterPhone({
  // The wallet uses the first address and Airclasp the second, so this also proves the two can talk.
  start: () => startWalletConnect(walletconnect.projectId, process.argv[2]),
  open: async link => { if (link.includes('?')) await wallet.pair(pairingIn(link)) },
  // The person comes back after a moment, so the line is dropped and picked up again each time.
  onReturn: tell => { const timer = setTimeout(tell, 300); return () => clearTimeout(timer) },
})
const account = await app.connect()
assert.equal(account, wallet.key.publicKey())
console.log('Connected')
assert.equal(await app.signText(account, 'hello'), signText('hello', Uint8Array.from(wallet.key.rawSecretKey())))
console.log('Signed a message')
const draft = new TransactionBuilder(new Account(account, '1'), {fee: BASE_FEE, networkPassphrase: Networks.TESTNET})
  .addOperation(Operation.bumpSequence({bumpTo: '2'})).setTimeout(60).build()
const signed = TransactionBuilder.fromXDR(await app.sign(account, draft.toXDR()), Networks.TESTNET)
assert.ok(wallet.key.verify(draft.hash(), signed.signatures[0].signature))
console.log('Signed a transaction', toHex(draft.hash()).slice(0, 8))
await app.disconnect()
assert.deepEqual(wallet.asked, ['connect', 'stellar_signMessage', 'stellar_signXDR'])
clearTimeout(late)
process.exit(0)
