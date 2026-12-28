import type {KeyValueStore} from '../core/wallet.ts'
import type {Link} from '../core/protocol.ts'

export type SecretName = 'account' | 'device' | 'palm'

export interface SecretStore {
  removePalm(): Promise<void>
  get(name: SecretName): Promise<string | null>
  set(name: SecretName, value: string): Promise<void>
}

export type Peer = {id: string; name: string; suffix: string}

/** Finds nearby phones and carries messages between two of them. */
export interface Radio {
  readonly simulated: boolean
  /** Asks for whatever permission the phone needs. Throws with a plain reason if it cannot start. */
  prepare(): Promise<void>
  /** Be visible to payers until the returned function is called. */
  listen(self: Omit<Peer, 'id'>, onLink: (link: Link) => void, onError: (reason: string) => void): () => void
  /** Look for people who are receiving. `onPeers` always gets the full current list. */
  find(onPeers: (peers: Peer[]) => void, onError: (reason: string) => void): () => void
  connect(peerId: string): Promise<Link>
}

/** What a phone, or a pretend phone in the browser, provides to the app. */
export type Platform = {
  store: KeyValueStore
  secrets: SecretStore
  radio: Radio
  random(bytes: number): Uint8Array
  /** Internet, not Bluetooth. Payments must work while this is false. */
  online(): boolean
  onOnline(handler: () => void): () => void
  /** Face, fingerprint or PIN. Resolves false when the owner cancels. */
  unlock(reason: string): Promise<boolean>
}
