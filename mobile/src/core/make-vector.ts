// Regenerates claim.vector.json, the fixture both test suites check against.
// Run from the repo root: node mobile/src/core/make-vector.ts
import {writeFileSync} from 'node:fs'
import {ed25519} from '@noble/curves/ed25519.js'
import {sha256} from '@noble/hashes/sha2.js'
import {Networks, StrKey} from '@stellar/stellar-sdk'
import {claimMessage, signClaim} from './claim.ts'
import {toHex, utf8} from './bytes.ts'

// Fixed test values. They have never held anything.
const deviceSecret = new Uint8Array(32).fill(7)
const deployment = {
  networkPassphrase: Networks.TESTNET,
  contract: StrKey.encodeContract(new Uint8Array(32).fill(1)),
  asset: 'unused',
}
const claim = {
  reserveId: '42',
  paymentId: toHex(sha256(utf8('order 1'))),
  to: StrKey.encodeEd25519PublicKey(ed25519.getPublicKey(new Uint8Array(32).fill(9))),
  amount: '150000000',
  expiresAt: 1_800_000_000,
}
const vector = {
  networkPassphrase: deployment.networkPassphrase,
  networkId: toHex(sha256(utf8(deployment.networkPassphrase))),
  contract: deployment.contract,
  ...claim,
  expiresAt: String(claim.expiresAt),
  deviceKey: toHex(ed25519.getPublicKey(deviceSecret)),
  message: toHex(claimMessage(deployment, claim)),
  signature: signClaim(deployment, claim, deviceSecret).signature,
}
writeFileSync(new URL('./claim.vector.json', import.meta.url), JSON.stringify(vector, null, 2) + '\n')
