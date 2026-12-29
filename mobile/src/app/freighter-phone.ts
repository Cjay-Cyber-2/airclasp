import type {SignClient as Client} from '@walletconnect/sign-client'
import {toHex} from '../core/bytes.ts'
import type {WalletApp} from './platform.ts'
import {walletWait, type WalletWait} from './wallet-wait.ts'

const CHAIN = 'stellar:testnet'
const METHODS = ['stellar_signXDR', 'stellar_signMessage']
/** Freighter was renamed Varial. The app kept its old link name. */
const OPEN = 'freighterwallet://'
const APPROVE_LIMIT = 5 * 60_000
const REACH_LIMIT = 40_000
/** WalletConnect normally answers in two or three seconds, so a longer silence means a dead line. */
const FIRST_LIMIT = 15_000
const SEND_LIMIT = 8000
/** WalletConnect's two addresses. Some internet providers block one of them. */
const RELAYS = ['relay.walletconnect.org', 'relay.walletconnect.com']

type Session = {
  topic: string; expiry: number; namespaces: Record<string, {accounts: string[]}>
  peer?: {metadata?: {redirect?: {native?: string}}}
}
/** The few parts of WalletConnect's client that are used here. */
export type Link = {
  connect(ask: object): Promise<{uri?: string; approval(): Promise<Session>}>
  request<T>(ask: {topic: string; chainId: string; request: {method: string; params: object}}): Promise<T>
  disconnect(ask: {topic: string; reason: {code: number; message: string}}): Promise<void>
  session: {getAll(): Session[]}
  on?(event: 'session_request_sent', tell: (sent: {topic: string}) => void): unknown
  off?(event: 'session_request_sent', tell: (sent: {topic: string}) => void): unknown
  /** Connects again and collects answers that came while this app was behind another one. */
  wake?(): Promise<void>
}
type Surroundings = {
  start(): Promise<Link>
  open(url: string): Promise<unknown>
  /** Says in plain words why WalletConnect did not answer. */
  explain?(): Promise<string>
  /** Tells when the person comes back from the wallet. Returns a way to stop telling. */
  onReturn?(tell: () => void): () => void
  /** Brings this app back in front, where Android allows it. */
  comeBack?(): void
  reachLimit?: number
}

const accountOf = (session: Session) => session.namespaces.stellar?.accounts[0]?.split(':')[2]
const fromBase64 = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0))
class Stopped extends Error {}
const refused = (reason: unknown) => {
  if (reason instanceof Stopped) return reason
  const {message = '', code} = (reason ?? {}) as {message?: string; code?: number}
  return code === 5000 || code === 4001 || /reject|declin|denied/i.test(message)
    ? new Error('You said no in your wallet, so nothing happened')
    : /network|chain|namespace/i.test(message) ? new Error('Switch your wallet to Test Net, then try again')
      : new Error('Your wallet did not answer. Open it, unlock it, then try again')
}
/** Stops waiting after a while, or when the person cancels. */
const waitFor = <T>(work: Promise<T>, limit: number, wait: Omit<WalletWait, 'cancel'>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const stop = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('No answer')), limit)
    walletWait.set({...wait, cancel: () => fail(new Stopped('Stopped. Nothing was connected or signed'))})
  })
  return Promise.race([work, stop]).finally(() => {
    clearTimeout(timer)
    walletWait.set(null)
  })
}
/** The wallet must not open before the question is on its way, or it opens with nothing to approve. */
const whenSent = (client: Link, topic: string): Promise<void> => {
  if (!client.on) return Promise.resolve()
  let done = () => {}
  let timer: ReturnType<typeof setTimeout>
  const tell = (sent: {topic: string}) => { if (sent.topic === topic) done() }
  client.on('session_request_sent', tell)
  return new Promise<void>(resolve => {
    done = resolve
    timer = setTimeout(resolve, SEND_LIMIT)
  }).finally(() => {
    clearTimeout(timer)
    client.off?.('session_request_sent', tell)
  })
}
/** Only an app's own link, never a web page or a file. */
const appLink = (session: Session) => {
  const link = session.peer?.metadata?.redirect?.native
  return link && /^[a-z][a-z0-9+.-]*:/i.test(link) && !/^(https?|file|content|intent|javascript|data|tel|sms|mailto):/i.test(link) ? link : null
}

/** A wallet app on this phone, reached through WalletConnect. Its keys never leave it. */
export function freighterPhone({start, open, explain, onReturn, comeBack, reachLimit = REACH_LIMIT}: Surroundings): WalletApp {
  let started: Promise<Link> | null = null
  const link = () => {
    started ??= start().catch(reason => {
      started = null
      throw reason
    })
    return started
  }
  const REACHING = {detail: 'Reaching WalletConnect, which carries messages to your wallet'}
  const reach = async <T>(work: Promise<T>): Promise<T> => {
    work.catch(() => {})
    try {
      return await waitFor(work, reachLimit, REACHING)
    } catch (reason) {
      if (reason instanceof Stopped) throw reason
      // Begin again next time, perhaps through the other address.
      started = null
      throw new Error(await explain?.() ?? 'Could not reach WalletConnect. Check the internet and try again')
    }
  }
  /** Android cuts the line while the wallet is in front. Pick it up again as soon as the person is back. */
  const listenAgain = <T>(client: Link, work: Promise<T>): Promise<T> => {
    const stop = onReturn?.(() => void client.wake?.().catch(() => {}))
    return work.finally(() => stop?.())
  }
  const ask = async <T>(account: string, method: string, params: object): Promise<T> => {
    const client = await reach(link())
    const session = client.session.getAll().filter(entry => accountOf(entry) === account && entry.expiry * 1000 > Date.now()).at(-1)
    if (!session) throw new Error('Your wallet is no longer connected. Connect it again on the Wallet page')
    const sent = whenSent(client, session.topic)
    const answer = client.request<T>({topic: session.topic, chainId: CHAIN, request: {method, params}})
    answer.catch(() => {})
    const native = appLink(session)
    const again = native ? () => void open(native).catch(() => {}) : undefined
    let answered = false
    answer.then(() => { answered = true }, () => { answered = true })
    void sent.then(() => { if (!answered) again?.() })
    return listenAgain(client, waitFor(answer, APPROVE_LIMIT, {again})).catch(reason => { throw refused(reason) })
  }
  return {
    anyWallet: true,
    async connect(any = false) {
      let client = await reach(link())
      const invite = () => client.connect({
        optionalNamespaces: {stellar: {chains: [CHAIN], methods: METHODS, events: ['accountsChanged']}},
      })
      const first = invite()
      first.catch(() => {})
      const {uri, approval} = await waitFor(first, Math.min(FIRST_LIMIT, reachLimit), REACHING).catch(async reason => {
        if (reason instanceof Stopped) throw reason
        // A line opened on a weak connection can stay silent for good. A new one usually works.
        started = null
        client = await reach(link())
        return reach(invite())
      })
      if (!uri) throw new Error('Could not start the connection. Try again')
      const answer = approval()
      answer.catch(() => {})
      // A plain wc: link makes Android list every wallet that takes WalletConnect.
      const address = any ? uri : `${OPEN}wc-redirect?uri=${encodeURIComponent(uri)}`
      await open(address).catch(() => {
        throw new Error(any ? 'No other wallet on this phone takes WalletConnect. Install one, or use Varial'
          : 'Varial (Freighter) is not on this phone. Install it from the Play Store, then try again')
      })
      const again = () => void open(address).catch(() => {})
      const account = accountOf(await listenAgain(client, waitFor(answer, APPROVE_LIMIT, {again})).catch(reason => { throw refused(reason) }))
      if (!account) throw new Error('Your wallet did not share a Stellar account. Try another wallet')
      return account
    },
    async signText(account, text) {
      const {signature} = await ask<{signature: string}>(account, 'stellar_signMessage', {message: text})
      return toHex(fromBase64(signature))
    },
    async sign(account, transaction) {
      const {signedXDR} = await ask<{signedXDR: string}>(account, 'stellar_signXDR', {xdr: transaction})
      comeBack?.()
      return signedXDR
    },
    async disconnect() {
      const client = await link()
      await Promise.all(client.session.getAll().map(({topic}) =>
        client.disconnect({topic, reason: {code: 6000, message: 'The owner disconnected'}}).catch(() => {})))
    },
  }
}

type Visit = (url: string) => Promise<{headers: {get(name: string): string | null}}>
/** Any reply at all, even an error page, shows that the address can be reached. */
const knock = (host: string, visit: Visit, limit: number) => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    visit(`https://${host}/`).then(({headers}) => ({host, clock: Date.parse(headers.get('date') ?? '')})),
    new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('No reply')), limit) }),
  ]).finally(() => clearTimeout(timer))
}
export async function reachableRelay(visit: Visit = fetch, limit = 8000) {
  const tries = RELAYS.map(host => knock(host, visit, limit))
  // The usual address wins when both reply.
  return await tries[0].catch(() => tries[1]).catch(() => null)
}
export async function explainSilence(visit: Visit = fetch, now = Date.now(), limit = 8000): Promise<string> {
  const relay = await reachableRelay(visit, limit)
  if (!relay) return 'This internet connection cannot reach WalletConnect. Switch between Wi-Fi and mobile data, or turn on a VPN, then try again'
  if (Math.abs(relay.clock - now) > 5 * 60_000) return 'This phone’s clock is wrong, and WalletConnect refuses that. Set the date and time to automatic, then try again'
  return 'WalletConnect did not answer in time. Try again'
}

type Core = {core: {relayer: {relayUrl?: string; transportClose(): Promise<void>; transportOpen(url: string): Promise<void>; restartTransport(): Promise<void>}}}
let begun = false
/** Loaded only when someone picks a wallet app, because the client is large. */
export async function startWalletConnect(projectId: string, relay?: string): Promise<Link> {
  const [{SignClient}, found] = await Promise.all([
    import('@walletconnect/sign-client') as Promise<{SignClient: typeof Client}>, relay ? {host: relay}
      // A weak connection often fails once and works a moment later.
      : reachableRelay().then(async found => found ?? (await new Promise(resolve => setTimeout(resolve, 3000)), reachableRelay())),
  ])
  if (!found) throw new Error('Neither WalletConnect address replied')
  const relayUrl = `wss://${found.host}`
  const client = await SignClient.init({
    projectId, relayUrl, logger: 'silent',
    metadata: {
      name: 'Airclasp', description: 'Pay with your hand, even offline', url: 'https://github.com/Cjay-Cyber-2/airclasp',
      icons: [], redirect: {native: 'airclasp://'},
    },
  })
  // A second start gets the first one's connection back, which may be dead or point at an address that is blocked.
  const {relayer} = (client as unknown as Core).core
  if (begun || relayer.relayUrl !== relayUrl) {
    await relayer.transportClose()
    await relayer.transportOpen(relayUrl).catch(() => {})
  }
  begun = true
  return Object.assign(client as unknown as Link, {wake: () => relayer.restartTransport()})
}
