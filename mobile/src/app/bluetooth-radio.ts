import {fromHex, toHex} from '../core/bytes.ts'
import {PacketReader, toPackets} from '../core/framing.ts'
import type {Link} from '../core/protocol.ts'
import type {Peer, Radio} from './platform.ts'

type Events = {
  onPeer: (peer: Peer) => void
  onOpen: (event: {link: string; packetSize: number}) => void
  onPacket: (event: {link: string; hex: string}) => void
  onClose: (event: {link: string}) => void
  onProblem: (event: {reason: string}) => void
}
/** modules/airclasp-radio. It moves packets and decides nothing. */
export interface RadioModule {
  /** True once Bluetooth is on. Android shows its own one-tap question first if it is off. */
  power(): Promise<boolean>
  listen(name: string, suffix: string): Promise<void>
  stopListening(): Promise<void>
  find(): Promise<void>
  stopFinding(): Promise<void>
  connect(peerId: string): Promise<string>
  send(link: string, hex: string): Promise<void>
  close(link: string): Promise<void>
  /** Not radio, but it needs no module of its own. Android undoes it when the app leaves the front. */
  screen(awake: boolean, bright: boolean): Promise<void>
  addListener<K extends keyof Events>(event: K, handler: Events[K]): {remove(): void}
}

const LOST_AFTER_MS = 6_000

/** Whole messages over one Bluetooth connection. */
class BluetoothLink implements Link {
  readonly #radio: RadioModule
  readonly #id: string
  readonly #packetSize: number
  readonly #reader = new PacketReader()
  #early: Uint8Array[] = []
  #message: ((bytes: Uint8Array) => void) | null = null
  #closeHandlers: (() => void)[] = []
  #open = true

  constructor(radio: RadioModule, id: string, packetSize: number) {
    this.#radio = radio
    this.#id = id
    this.#packetSize = packetSize
  }

  send(message: Uint8Array) {
    if (!this.#open) return
    for (const packet of toPackets(message, this.#packetSize)) void this.#radio.send(this.#id, toHex(packet)).catch(() => this.close())
  }

  onMessage(handler: (message: Uint8Array) => void) {
    this.#message = handler
    for (const message of this.#early.splice(0)) handler(message)
  }

  onClose(handler: () => void) { this.#closeHandlers.push(handler) }
  close() { if (this.#open) void this.#radio.close(this.#id).catch(() => {}) }

  packet(bytes: Uint8Array) {
    try {
      for (const message of this.#reader.push(bytes)) this.#message ? this.#message(message) : this.#early.push(message)
    } catch {
      this.close()
    }
  }

  closed() {
    if (!this.#open) return
    this.#open = false
    this.#closeHandlers.forEach(handler => handler())
  }
}

export class BluetoothRadio implements Radio {
  readonly simulated = false
  readonly #radio: RadioModule
  readonly #askPermission: () => Promise<boolean>
  #links = new Map<string, BluetoothLink>()
  /** Links this phone asked for and is still waiting on. */
  #dialing = new Map<string, {open: (link: Link) => void; fail: (error: Error) => void}>()
  #onLink: ((link: Link) => void) | null = null

  constructor(radio: RadioModule, askPermission: () => Promise<boolean>) {
    this.#radio = radio
    this.#askPermission = askPermission
    radio.addListener('onOpen', ({link, packetSize}) => {
      const opened = new BluetoothLink(radio, link, packetSize)
      this.#links.set(link, opened)
      const dial = this.#dialing.get(link)
      this.#dialing.delete(link)
      if (dial) dial.open(opened)
      else if (this.#onLink) this.#onLink(opened)
      else opened.close()
    })
    radio.addListener('onPacket', ({link, hex}) => this.#links.get(link)?.packet(fromHex(hex)))
    radio.addListener('onClose', ({link}) => {
      this.#dialing.get(link)?.fail(new Error('Could not connect. Keep Receive open on the other phone, then try again'))
      this.#dialing.delete(link)
      this.#links.get(link)?.closed()
      this.#links.delete(link)
    })
  }

  async prepare() {
    if (!await this.#askPermission()) throw new Error('Airclasp needs the Nearby devices permission to reach the other phone')
    if (!await this.#radio.power()) throw new Error('Airclasp needs Bluetooth to reach the other phone. Press Try again and allow it')
  }

  listen(self: Omit<Peer, 'id'>, onLink: (link: Link) => void, onError: (reason: string) => void) {
    this.#onLink = onLink
    const problems = this.#radio.addListener('onProblem', ({reason}) => onError(reason))
    this.#radio.listen(self.name, self.suffix).catch((error: Error) => onError(error.message))
    return () => {
      this.#onLink = null
      problems.remove()
      void this.#radio.stopListening()
    }
  }

  find(onPeers: (peers: Peer[]) => void, onError: (reason: string) => void) {
    const seen = new Map<string, {peer: Peer; atMs: number}>()
    let shown = ''
    const show = () => {
      // The search rests while a connection is made, so nobody is missing yet.
      if (this.#dialing.size) for (const entry of seen.values()) entry.atMs = Date.now()
      for (const [id, {atMs}] of seen) if (Date.now() - atMs > LOST_AFTER_MS) seen.delete(id)
      const peers = [...seen.values()].map(entry => entry.peer)
      const next = JSON.stringify(peers)
      if (next !== shown) onPeers(peers)
      shown = next
    }
    const peers = this.#radio.addListener('onPeer', ({id, name, suffix}) => {
      // The same phone under a new address replaces the old one.
      for (const [old, {peer}] of seen) if (old !== id && peer.name === name && peer.suffix === suffix) seen.delete(old)
      seen.set(id, {peer: {id, name, suffix}, atMs: Date.now()})
      show()
    })
    const problems = this.#radio.addListener('onProblem', ({reason}) => onError(reason))
    const timer = setInterval(show, 1000)
    this.#radio.find().catch((error: Error) => onError(error.message))
    return () => {
      clearInterval(timer)
      peers.remove()
      problems.remove()
      void this.#radio.stopFinding()
    }
  }

  async connect(peerId: string): Promise<Link> {
    const link = await this.#radio.connect(peerId)
    return new Promise((open, fail) => this.#dialing.set(link, {open, fail}))
  }
}
