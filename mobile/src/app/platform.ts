import type {KeyValueStore} from '../core/wallet.ts'
import type {Link} from '../core/protocol.ts'

/** `account` is this phone's own Stellar key. `device` holds one reserve key for each account. */
export type SecretName = 'account' | 'device' | 'palm' | 'pin'

export interface SecretStore {
  remove(name: SecretName): Promise<void>
  get(name: SecretName): Promise<string | null>
  set(name: SecretName, value: string): Promise<void>
}

export type Peer = {id: string; name: string; suffix: string}

/** Finds nearby phones and carries messages between two of them. */
export interface Radio {
  readonly simulated: boolean
  /** Asks to turn Bluetooth on if it is off. Throws with a plain reason if it cannot start. */
  prepare(): Promise<void>
  /** Be visible to payers until the returned function is called. */
  listen(self: Omit<Peer, 'id'>, onLink: (link: Link) => void, onError: (reason: string) => void): () => void
  /** Look for people who are receiving. `onPeers` always gets the full current list. */
  find(onPeers: (peers: Peer[]) => void, onError: (reason: string) => void): () => void
  connect(peerId: string): Promise<Link>
}

/** A wallet the person already has. It keeps its own keys and asks its owner before signing. */
export interface WalletApp {
  /** Whether wallets other than Freighter can be asked too. */
  anyWallet?: boolean
  /** Returns the account the owner chose to share. `any` lets them pick from every wallet on the phone. */
  connect(any?: boolean): Promise<string>
  /** Signs plain text the SEP-53 way. Returns hex. */
  signText(account: string, text: string): Promise<string>
  /** Signs a transaction. Takes and returns XDR text. */
  sign(account: string, transaction: string): Promise<string>
  disconnect(): Promise<void>
}

/** The phone's own screen. */
export interface PhoneScreen {
  /** Stays awake, and at full brightness if asked, until the returned function is called. */
  hold(bright: boolean): () => void
}

/** What a phone, or a pretend phone in the browser, provides to the app. */
export type Platform = {
  store: KeyValueStore
  secrets: SecretStore
  radio: Radio
  /** Missing in the browser, which cannot change a screen. */
  screen?: PhoneScreen
  random(bytes: number): Uint8Array
  /** Internet, not Bluetooth. Payments must work while this is false. */
  online(): boolean
  onOnline(handler: () => void): () => void
  /** Says why, in plain words, when Freighter cannot be reached from here. */
  freighter: WalletApp | {unavailable: string}
}
