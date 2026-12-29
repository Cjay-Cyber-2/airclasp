import {pbkdf2} from '@noble/hashes/pbkdf2.js'
import {sha256} from '@noble/hashes/sha2.js'
import {fromHex, toHex, utf8} from './bytes.ts'
import type {KeyValueStore} from './wallet.ts'

export const PIN_LENGTH = 4
/** Wrong tries before the first wait. Each wrong try after that doubles the wait. */
const FREE_TRIES = 4
const FIRST_WAIT_MS = 30_000
const LONGEST_WAIT_MS = 3_600_000
const TRIES_KEY = 'pin-tries'

const digest = (pin: string, salt: Uint8Array) => toHex(pbkdf2(sha256, utf8(pin), salt, {c: 2_000, dkLen: 32}))

export const isPin = (pin: string) => /^\d{4}$/.test(pin)

/** What is kept on the phone, in its secure storage. The PIN itself is never saved. */
export function sealPin(pin: string, salt: Uint8Array): string {
  if (!isPin(pin)) throw new Error(`Choose ${PIN_LENGTH} numbers`)
  return `${toHex(salt)}:${digest(pin, salt)}`
}

type Tries = {wrong: number; untilMs: number}

/** Airclasp's own PIN. It slows guessing down, and the count survives closing the app. */
export class PinGuard {
  readonly #store: KeyValueStore
  constructor(store: KeyValueStore) { this.#store = store }

  get #tries(): Tries { return JSON.parse(this.#store.get(TRIES_KEY) ?? '{"wrong":0,"untilMs":0}') as Tries }

  /** Throws a plain reason when the PIN is wrong or too many were tried. */
  check(sealed: string, pin: string, nowMs: number) {
    const {wrong, untilMs} = this.#tries
    if (nowMs < untilMs) throw new Error(`Too many wrong PINs. Try again in ${wait(Math.min(untilMs - nowMs, LONGEST_WAIT_MS))}`)
    const [salt, expected] = sealed.split(':')
    if (digest(pin, fromHex(salt)) === expected) return this.reset()
    const next = wrong + 1
    const pause = next < FREE_TRIES ? 0 : Math.min(FIRST_WAIT_MS * 2 ** (next - FREE_TRIES), LONGEST_WAIT_MS)
    this.#store.set(TRIES_KEY, JSON.stringify({wrong: next, untilMs: pause ? nowMs + pause : 0}))
    throw new Error(pause ? `Wrong PIN. Try again in ${wait(pause)}` : 'Wrong PIN. Try again')
  }

  reset() { this.#store.set(TRIES_KEY, '{"wrong":0,"untilMs":0}') }
}

const wait = (ms: number) => ms < 90_000 ? `${Math.ceil(ms / 1000)} seconds` : `${Math.ceil(ms / 60_000)} minutes`
