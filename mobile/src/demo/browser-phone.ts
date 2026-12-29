import {freighterExtension} from '../app/freighter-extension.ts'
import {Phone} from '../app/phone.ts'
import type {Platform} from '../app/platform.ts'
import {SimulatedAir} from '../app/simulated-radio.ts'
import {parseAmount} from '../airlock.ts'
import type {Network} from '../chain/chain.ts'
import {OWNER, palmsFrom} from './drawn-frames.ts'

/** Shown on the page, because the judge holds both phones. */
export const DEMO_PIN = '1234'

/** Pretend hardware for one phone on the demo page. Its internet can be switched off. */
export class BrowserPlatform implements Platform {
  readonly id: string
  readonly radio: Platform['radio']
  readonly store: Platform['store']
  readonly secrets: Platform['secrets']
  readonly freighter = freighterExtension
  #online = true
  #listeners = new Set<() => void>()

  constructor(id: string, air: SimulatedAir) {
    this.id = id
    this.radio = air.radio(id)
    const key = (name: string) => `airclasp:${id}:${name}`
    this.store = {
      get: name => localStorage.getItem(key(name)),
      set: (name, value) => localStorage.setItem(key(name), value),
    }
    // Worthless testnet keys only. The phone app keeps its keys in the phone's secure storage.
    this.secrets = {
      remove: async name => localStorage.removeItem(key(`secret:${name}`)),
      get: async name => localStorage.getItem(key(`secret:${name}`)),
      set: async (name, value) => localStorage.setItem(key(`secret:${name}`), value),
    }
  }

  random = (length: number) => crypto.getRandomValues(new Uint8Array(length))
  online = () => this.#online
  onOnline = (handler: () => void) => {
    this.#listeners.add(handler)
    return () => void this.#listeners.delete(handler)
  }
  #changed() { this.#listeners.forEach(handler => handler()) }

  setOnline(online: boolean) {
    this.#online = online
    this.#changed()
  }
}

export type DemoPhone = {platform: BrowserPlatform; phone: Phone; title: string}

export function makePhones(network: Network): [DemoPhone, DemoPhone] {
  const air = new SimulatedAir()
  const make = (id: string, title: string): DemoPhone => {
    const platform = new BrowserPlatform(id, air)
    return {platform, phone: new Phone(platform, network), title}
  }
  return [make('payer', 'Cjay’s phone'), make('payee', 'Ada’s phone')]
}

/** Runs the same calls the setup screens make, on the real test network. */
export async function setUpBoth([payer, payee]: [DemoPhone, DemoPhone], say: (step: string) => void) {
  say('Making two test wallets on Stellar')
  await Promise.all([[payer, 'Cjay'], [payee, 'Ada']].map(async ([entry, name]) => {
    const {phone} = entry as DemoPhone
    if (phone.wallet.state.account) return
    if (!phone.hasPin) await phone.setPin(DEMO_PIN)
    phone.wallet.setName(name as string)
    await phone.connect('airclasp')
  }))
  if (!usesOwnHand() && !payer.phone.hasPalm) {
    say('Teaching Cjay’s phone the drawn palm')
    await payer.phone.enroll(palmsFrom('enroll', OWNER))
  }
  say('Setting 100 test USDC aside on Cjay’s phone')
  if (!payer.phone.wallet.available(Date.now())) await payer.phone.addFunds(parseAmount('100').toString(), DEMO_PIN)
  say('Letting Ada’s phone copy the public list of reserves')
  await payee.phone.sync()
}

const OWN_HAND = 'airclasp:demo:own-hand'
/** True when Cjay's phone should know the hand in front of this computer's camera, not the drawn one. */
export const usesOwnHand = () => localStorage.getItem(OWN_HAND) !== null

/**
 * A phone knows one palm. Changing between the drawn hand and a real one forgets the old palm, or
 * the new hand would always be refused. A real hand is taught on screen, on the first Send.
 */
export async function changeHand(payer: Phone, own: boolean) {
  if (own) {
    localStorage.setItem(OWN_HAND, 'yes')
    await payer.forgetPalm()
  } else {
    localStorage.removeItem(OWN_HAND)
    await payer.enroll(palmsFrom('enroll', OWNER))
  }
}

export function forgetBoth() {
  Object.keys(localStorage).filter(key => key.startsWith('airclasp:')).forEach(key => localStorage.removeItem(key))
}
