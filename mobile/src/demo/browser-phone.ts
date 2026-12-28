import {Phone} from '../app/phone.ts'
import type {Platform} from '../app/platform.ts'
import {SimulatedAir} from '../app/simulated-radio.ts'
import {parseAmount} from '../airlock.ts'
import type {Network} from '../chain/chain.ts'
import {palmsFrom} from './drawn-frames.ts'

export type Question = {reason: string; answer: (yes: boolean) => void}

/** Pretend hardware for one phone on the demo page. Its internet can be switched off. */
export class BrowserPlatform implements Platform {
  readonly id: string
  readonly radio: Platform['radio']
  readonly store: Platform['store']
  readonly secrets: Platform['secrets']
  /** Set while "Set up both phones" runs, so its own setup steps do not each ask for a tap. */
  settingUp = false
  question: Question | null = null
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
      removePalm: async () => localStorage.removeItem(key('secret:palm')),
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

  unlock = (reason: string) => this.settingUp ? Promise.resolve(true) : new Promise<boolean>(resolve => {
    this.question?.answer(false)
    this.question = {reason, answer: yes => {
      this.question = null
      this.#changed()
      resolve(yes)
    }}
    this.#changed()
  })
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
export async function setUpBoth([payer, payee]: [DemoPhone, DemoPhone], person: number, say: (step: string) => void) {
  payer.platform.settingUp = true
  try {
    say('Making two test wallets on Stellar')
    await Promise.all([[payer, 'Cjay'], [payee, 'Ada']].map(async ([entry, name]) => {
      const {phone} = entry as DemoPhone
      if (!phone.wallet.state.account) await phone.createWallet(name as string)
    }))
    say('Teaching Cjay’s phone the drawn palm')
    if (!payer.phone.hasPalm) await payer.phone.enroll(palmsFrom('enroll', person))
    say('Locking 100 test USDC in Cjay’s offline reserve')
    if (!payer.phone.wallet.available(Date.now())) await payer.phone.addFunds(parseAmount('100').toString())
    say('Letting Ada’s phone copy the public list of reserves')
    await payee.phone.sync()
  } finally {
    payer.platform.settingUp = false
  }
}

export function forgetBoth() {
  Object.keys(localStorage).filter(key => key.startsWith('airclasp:')).forEach(key => localStorage.removeItem(key))
}
