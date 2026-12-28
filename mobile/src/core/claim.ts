import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {StrKey} from '@stellar/stellar-sdk'
import {concat, fromHex, toHex, uintBytes, utf8} from './bytes.ts'

/** Which deployment a signature belongs to. Part of every signed message. */
export type Deployment = {
  networkPassphrase: string
  contract: string
  asset: string
}

export type Claim = {
  reserveId: string
  paymentId: string
  to: string
  amount: string
  expiresAt: number
}

export type SignedClaim = {claim: Claim; signature: string}

const DOMAIN = utf8('airclasp:claim:v1')
// ScVal::Address discriminant, then ScAddress account (plus key type) or contract.
const ACCOUNT_PREFIX = fromHex('000000120000000000000000')
const CONTRACT_PREFIX = fromHex('0000001200000001')

function addressXdr(address: string): Uint8Array {
  if (StrKey.isValidContract(address)) return concat(CONTRACT_PREFIX, StrKey.decodeContract(address))
  if (StrKey.isValidEd25519PublicKey(address)) {
    return concat(ACCOUNT_PREFIX, StrKey.decodeEd25519PublicKey(address))
  }
  throw new Error('Unsupported address')
}

export const accountKey = (address: string): Uint8Array => {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error('Unsupported account')
  return StrKey.decodeEd25519PublicKey(address)
}

/** The exact bytes `message` builds in contracts/reserve/src/lib.rs. */
export function claimMessage(deployment: Deployment, claim: Claim): Uint8Array {
  const paymentId = fromHex(claim.paymentId)
  if (paymentId.length !== 32) throw new Error('Bad payment ID')
  return concat(
    DOMAIN,
    sha256(utf8(deployment.networkPassphrase)),
    addressXdr(deployment.contract),
    uintBytes(BigInt(claim.reserveId), 8),
    paymentId,
    addressXdr(claim.to),
    uintBytes(BigInt(claim.amount), 16),
    uintBytes(BigInt(claim.expiresAt), 8),
  )
}

export function signClaim(deployment: Deployment, claim: Claim, deviceSecret: Uint8Array): SignedClaim {
  return {claim, signature: toHex(ed25519.sign(claimMessage(deployment, claim), deviceSecret))}
}

export function verifyClaim(deployment: Deployment, signed: SignedClaim, deviceKey: string): boolean {
  try {
    return ed25519.verify(
      fromHex(signed.signature), claimMessage(deployment, signed.claim), fromHex(deviceKey), {zip215: false},
    )
  } catch {
    return false
  }
}
