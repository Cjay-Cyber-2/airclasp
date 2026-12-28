// Puts the contract and a stand-in USDC on Stellar testnet and writes src/deployment.json.
// The keys it makes are used once and never printed or saved.
import {readFileSync, writeFileSync} from 'node:fs'
import {
  Address, Asset, BASE_FEE, Keypair, Networks, Operation, StrKey, TransactionBuilder, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk'
import {toHex} from '../src/core/bytes.ts'
import type {Network} from '../src/chain/chain.ts'

const RPC_URL = 'https://soroban-testnet.stellar.org'
const EXPLORER_URL = 'https://stellar.expert/explorer/testnet'
const DAY = 24 * 60 * 60

const server = new rpc.Server(RPC_URL)
const issuer = Keypair.random()
const wasm = new Uint8Array(readFileSync(process.argv[2]))

async function submit(operation: xdr.Operation, soroban = true) {
  const account = await server.getAccount(issuer.publicKey())
  let tx = new TransactionBuilder(account, {fee: String(Number(BASE_FEE) * 10), networkPassphrase: Networks.TESTNET})
    .addOperation(operation).setTimeout(60).build()
  if (soroban) tx = await server.prepareTransaction(tx)
  tx.sign(issuer)
  const sent = await server.sendTransaction(tx)
  const done = await server.pollTransaction(sent.hash, {attempts: 60, sleepStrategy: () => 1000})
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${sent.hash}: ${done.status}`)
  return {tx: sent.hash, value: done.returnValue ? scValToNative(done.returnValue) : null}
}
const create = (token: string, claimWindow: number) => submit(Operation.createCustomContract({
  address: Address.fromString(issuer.publicKey()), wasmHash: hash(wasm),
  constructorArgs: [nativeToScVal(token, {type: 'address'}), nativeToScVal(BigInt(claimWindow), {type: 'u64'})],
}))

await server.fundAddress(issuer.publicKey())
const usdc = new Asset('USDC', issuer.publicKey())
const token = await submit(Operation.createStellarAssetContract({asset: usdc}))
// A standing offer, so any new testnet account can swap free test XLM for test USDC.
await submit(Operation.manageSellOffer({selling: usdc, buying: Asset.native(), amount: '100000000', price: '0.1'}), false)
const upload = await submit(Operation.uploadContractWasm({wasm}))
const reserve = await create(token.value, DAY)
const shortWindow = await create(token.value, 5)

const network: Network = {
  networkPassphrase: Networks.TESTNET, contract: reserve.value, asset: `USDC:${issuer.publicKey()}`,
  rpcUrl: RPC_URL, explorerUrl: EXPLORER_URL, token: token.value,
}
if (!StrKey.isValidContract(network.contract)) throw new Error('No contract ID came back')
writeFileSync('src/deployment.json', JSON.stringify(network, null, 2) + '\n')
writeFileSync('../docs/testnet-deployment.json', JSON.stringify({
  deployedAt: new Date().toISOString(), contract: network.contract, wasmSha256: toHex(hash(wasm)),
  uploadTx: upload.tx, deployTx: reserve.tx, testUsdc: network.asset, testUsdcContract: token.value,
  refundTestContract: shortWindow.value, refundTestDeployTx: shortWindow.tx,
}, null, 2) + '\n')
console.log(`Contract ${network.contract}\nDeploy tx ${reserve.tx}`)
