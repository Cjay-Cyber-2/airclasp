import {xchacha20poly1305} from '@noble/ciphers/chacha.js'
import {x25519} from '@noble/curves/ed25519.js'
import {hkdf} from '@noble/hashes/hkdf.js'
import {sha256} from '@noble/hashes/sha2.js'
import {concat, fromUtf8, uintBytes, utf8} from './bytes.ts'

export type SessionKeys = {secret: Uint8Array; publicKey: Uint8Array}
export const sessionKeys = (random: Uint8Array): SessionKeys =>
  ({secret: random, publicKey: x25519.getPublicKey(random)})

/**
 * Encrypted channel between two phones. Each direction has its own key and a counter
 * nonce, so a message that is replayed, reordered or dropped fails to open.
 */
export class SecureChannel {
  readonly transcript: Uint8Array
  #sendKey: Uint8Array
  #receiveKey: Uint8Array
  #sent = 0n
  #received = 0n

  constructor(role: 'payer' | 'payee', own: SessionKeys, peer: Uint8Array) {
    const payer = role === 'payer' ? own.publicKey : peer
    const payee = role === 'payer' ? peer : own.publicKey
    this.transcript = sha256(concat(utf8('airclasp:session:v1'), payer, payee))
    const shared = x25519.getSharedSecret(own.secret, peer)
    const keys = hkdf(sha256, shared, this.transcript, utf8('airclasp:keys'), 64)
    const [toPayee, toPayer] = [keys.slice(0, 32), keys.slice(32)]
    this.#sendKey = role === 'payer' ? toPayee : toPayer
    this.#receiveKey = role === 'payer' ? toPayer : toPayee
  }

  seal(value: unknown): Uint8Array {
    const nonce = uintBytes(this.#sent++, 24)
    return xchacha20poly1305(this.#sendKey, nonce).encrypt(utf8(JSON.stringify(value)))
  }

  open(bytes: Uint8Array): unknown {
    const nonce = uintBytes(this.#received, 24)
    const plain = xchacha20poly1305(this.#receiveKey, nonce).decrypt(bytes)
    this.#received++
    return JSON.parse(fromUtf8(plain))
  }
}
