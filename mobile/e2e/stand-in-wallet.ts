// Stands in for Freighter's phone app on the other end of the real WalletConnect network.
// It says yes to everything with a throwaway test key, so it checks Airclasp's side, not Freighter itself.
import {createHash} from 'node:crypto'
import {SignClient} from '@walletconnect/sign-client'
import {Keypair, Networks, TransactionBuilder} from '@stellar/stellar-sdk'
import walletconnect from '../src/walletconnect.json' with {type: 'json'}

export async function standInWallet(key = Keypair.random()) {
  const client = await SignClient.init({
    projectId: walletconnect.projectId, logger: 'error', customStoragePrefix: 'stand-in',
    storageOptions: {database: ':memory:'},
    metadata: {name: 'Stand-in wallet', description: 'Test key, not Freighter', url: 'https://github.com/Cjay-Cyber-2/airclasp', icons: []},
  })
  const asked: string[] = []
  const wallet = {key, asked, lastAsk: Date.now(), problem: undefined as unknown,
    pair: (uri: string) => client.core.pairing.pair({uri}),
    close: () => client.core.relayer.transportClose()}
  const seen = (what: string) => { asked.push(what); wallet.lastAsk = Date.now() }

  client.on('session_proposal', ({id, params}) => {
    seen('connect')
    const {chains = [], methods, events} = params.optionalNamespaces.stellar
    client.approve({id, namespaces: {stellar: {chains, methods, events, accounts: chains.map(chain => `${chain}:${key.publicKey()}`)}}})
      .then(({acknowledged}) => acknowledged()).catch(error => { wallet.problem = error })
  })
  client.on('session_request', ({id, topic, params: {request: {method, params}}}) => {
    seen(method)
    let result: object | undefined
    if (method === 'stellar_signMessage') {
      const digest = createHash('sha256').update(`Stellar Signed Message:\n${params.message}`).digest()
      result = {signature: Buffer.from(key.sign(digest)).toString('base64'), signerAddress: key.publicKey()}
    } else if (method === 'stellar_signXDR') {
      const transaction = TransactionBuilder.fromXDR(params.xdr, Networks.TESTNET)
      transaction.sign(key)
      result = {signedXDR: transaction.toXDR(), signerAddress: key.publicKey()}
    }
    client.respond({topic, response: result ? {id, jsonrpc: '2.0', result}
      : {id, jsonrpc: '2.0', error: {code: 5101, message: `The stand-in does not know ${method}`}}})
      .catch(error => { wallet.problem = error })
  })
  return wallet
}
/** The WalletConnect address inside the link that opens Freighter. */
export const pairingIn = (link: string) => decodeURIComponent(link.match(/^freighterwallet:\/\/wc-redirect\?uri=(.+)$/)![1])
