import {Account, Asset, BASE_FEE, Networks, Operation, StrKey, TransactionBuilder} from '@stellar/stellar-sdk'
import {parseAmount} from '../airlock.ts'
import {formatUnits} from '../core/wallet.ts'
import type {Network} from './chain.ts'

/** Only a browser wallet signs this funding transaction. No secrets enter the form. */
export function fundingPlan(network: Network, from: string, to: string, amount: string) {
  if (network.networkPassphrase !== Networks.TESTNET || network.rpcUrl !== 'https://soroban-testnet.stellar.org') {
    throw new Error('Only the Stellar test network is supported.')
  }
  if (!StrKey.isValidEd25519PublicKey(from) || !StrKey.isValidEd25519PublicKey(to) || from === to) {
    throw new Error('Paste the complete public address from My wallet on the other device.')
  }
  if (!/^[1-9]\d{0,2}$/.test(amount)) throw new Error('Enter 1 to 999 whole test USDC.')
  const [code, issuer] = network.asset.split(':')
  const asset = new Asset(code, issuer)
  if (code !== 'USDC' || asset.contractId(Networks.TESTNET) !== network.token) throw new Error('Unexpected test asset.')
  // The prototype issuer offers 10 test USDC per test XLM. Refuse any worse price.
  const sendMax = formatUnits(parseAmount(amount) / 10n)
  const transaction = (source: Account) => {
    if (source.accountId() !== from) throw new Error('Account changed. Connect again.')
    return new TransactionBuilder(source, {fee:BASE_FEE, networkPassphrase: Networks.TESTNET})
      .addOperation(Operation.pathPaymentStrictReceive({
        sendAsset:Asset.native(), sendMax, destination:to, destAsset:asset, destAmount:amount, path:[],
      })).setTimeout(120).build()
  }
  return {from, to, amount, sendMax, transaction}
}
