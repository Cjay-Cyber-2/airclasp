import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {accountKey, type Deployment} from './claim.ts'
import {concat, fromHex, toHex, utf8} from './bytes.ts'

/**
 * What a recipient asks for. A key kept on their phone signs it, so no wallet app is needed
 * while offline. `receiveProof` is that wallet's own word, given once online, for the key.
 */
export type PaymentRequest = {
  requestId: string
  name: string
  to: string
  /** The phone key that signs this request. For an account kept on the phone, the account key itself. */
  receiveKey: string
  /** Empty when `receiveKey` is the key of `to`. */
  receiveProof: string
  amount: string
  asset: string
  contract: string
  networkPassphrase: string
  /** The recipient's one-time session key, so nobody can sit between the two phones. */
  sessionKey: string
  expiresAtMs: number
}

export type SignedRequest = {request: PaymentRequest; signature: string}

const DOMAIN = utf8('airclasp:request:v2')

function requestMessage(request: PaymentRequest): Uint8Array {
  const fields = [
    request.requestId, request.name, request.to, request.receiveKey, request.receiveProof, request.amount, request.asset,
    request.contract, request.networkPassphrase, request.sessionKey, request.expiresAtMs,
  ]
  return concat(DOMAIN, utf8(JSON.stringify(fields)))
}

/** The exact text a wallet app shows its owner when it is connected. */
export const receiveMessage = (account: string, receiveKey: string) =>
  `Airclasp: this phone may ask for payments to my account.\nAccount: ${account}\nPhone key: ${receiveKey}`

/** Stellar's standard way to sign text (SEP-53), as Freighter and other wallets do it. */
const walletDigest = (text: string) => sha256(concat(utf8('Stellar Signed Message:\n'), utf8(text)))
export const signText = (text: string, secret: Uint8Array): string => toHex(ed25519.sign(walletDigest(text), secret))

/** True when the owner of `account` let this phone key ask for payments in their name. */
export function mayReceive(account: string, receiveKey: string, proof: string): boolean {
  const owner = accountKey(account)
  if (toHex(owner) === receiveKey) return true
  try {
    return ed25519.verify(fromHex(proof), walletDigest(receiveMessage(account, receiveKey)), owner, {zip215: false})
  } catch {
    return false
  }
}

export function signRequest(request: PaymentRequest, receiveSecret: Uint8Array): SignedRequest {
  return {request, signature: toHex(ed25519.sign(requestMessage(request), receiveSecret))}
}

/** Unique per request, and it commits to every term in it. */
export const paymentId = (request: PaymentRequest): string => toHex(sha256(requestMessage(request)))

export function verifyRequest(signed: SignedRequest, deployment: Deployment, sessionKey: string): PaymentRequest {
  const {request, signature} = signed
  const ok = ed25519.verify(
    fromHex(signature), requestMessage(request), fromHex(request.receiveKey), {zip215: false},
  )
  if (!ok || !mayReceive(request.to, request.receiveKey, request.receiveProof)) throw new Error('This request was not signed by the account it names')
  if (request.sessionKey !== sessionKey) throw new Error('This request belongs to another connection')
  if (request.contract !== deployment.contract ||
      request.networkPassphrase !== deployment.networkPassphrase ||
      request.asset !== deployment.asset) {
    throw new Error('This phone uses a different Airclasp network')
  }
  return request
}
