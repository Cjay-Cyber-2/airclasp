import {getNetworkDetails, isConnected, requestAccess, signMessage, signTransaction} from '@stellar/freighter-api'
import {Networks} from '@stellar/stellar-sdk'
import {toHex} from '../core/bytes.ts'
import type {WalletApp} from './platform.ts'

const fromBase64 = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0))
const refused = (error: unknown, otherwise: string) => {
  const {message} = (error ?? {}) as {message?: string}
  return new Error(/reject|declin|denied/i.test(message ?? '') ? 'You said no in Freighter, so nothing happened' : otherwise)
}
async function onTestnet() {
  const {error, networkPassphrase} = await getNetworkDetails()
  if (error || networkPassphrase !== Networks.TESTNET) throw new Error('Switch Freighter to Test Net, then try again')
}

/** Freighter in the Chrome extension, for the browser edition. */
export const freighterExtension: WalletApp = {
  async connect() {
    // Without the extension the next call would wait for ever.
    if (!(await isConnected()).isConnected) throw new Error('Freighter is not in this browser. Add the extension from freighter.app, then try again')
    const {address, error} = await requestAccess()
    if (error || !address) throw refused(error, 'Freighter did not answer. Install or unlock the extension, then try again')
    await onTestnet()
    return address
  },
  async signText(account, text) {
    const {signedMessage, signerAddress, error} = await signMessage(text, {address: account, networkPassphrase: Networks.TESTNET})
    if (error || !signedMessage || signerAddress !== account) throw refused(error, 'Freighter did not sign with the same account')
    return toHex(typeof signedMessage === 'string' ? fromBase64(signedMessage) : new Uint8Array(signedMessage))
  },
  async sign(account, transaction) {
    await onTestnet()
    const {signedTxXdr, signerAddress, error} = await signTransaction(transaction, {address: account, networkPassphrase: Networks.TESTNET})
    if (error || !signedTxXdr || signerAddress !== account) throw refused(error, 'Freighter did not sign with the same account')
    return signedTxXdr
  },
  async disconnect() {},
}
