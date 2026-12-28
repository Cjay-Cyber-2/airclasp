import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {accountKey, type Deployment} from './claim.ts'
import {concat, fromHex, toHex, utf8} from './bytes.ts'

/** What a recipient asks for. Signed by the Stellar account that will be paid. */
export type PaymentRequest = {
  requestId: string
  name: string
  to: string
  amount: string
  asset: string
  contract: string
  networkPassphrase: string
  /** The recipient's one-time session key, so nobody can sit between the two phones. */
  sessionKey: string
  expiresAtMs: number
}

export type SignedRequest = {request: PaymentRequest; signature: string}

const DOMAIN = utf8('airclasp:request:v1')

function requestMessage(request: PaymentRequest): Uint8Array {
  const fields = [
    request.requestId, request.name, request.to, request.amount, request.asset,
    request.contract, request.networkPassphrase, request.sessionKey, request.expiresAtMs,
  ]
  return concat(DOMAIN, utf8(JSON.stringify(fields)))
}

export function signRequest(request: PaymentRequest, accountSecret: Uint8Array): SignedRequest {
  return {request, signature: toHex(ed25519.sign(requestMessage(request), accountSecret))}
}

/** Unique per request, and it commits to every term in it. */
export const paymentId = (request: PaymentRequest): string => toHex(sha256(requestMessage(request)))

export function verifyRequest(signed: SignedRequest, deployment: Deployment, sessionKey: string): PaymentRequest {
  const {request, signature} = signed
  const ok = ed25519.verify(
    fromHex(signature), requestMessage(request), accountKey(request.to), {zip215: false},
  )
  if (!ok) throw new Error('This request was not signed by the account it names')
  if (request.sessionKey !== sessionKey) throw new Error('This request belongs to another connection')
  if (request.contract !== deployment.contract ||
      request.networkPassphrase !== deployment.networkPassphrase ||
      request.asset !== deployment.asset) {
    throw new Error('This phone uses a different Airclasp network')
  }
  return request
}
