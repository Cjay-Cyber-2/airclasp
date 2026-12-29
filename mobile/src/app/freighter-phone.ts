import type {SignClient as Client} from '@walletconnect/sign-client'
import {toHex} from '../core/bytes.ts'
import type {WalletApp} from './platform.ts'

const CHAIN = 'stellar:testnet'
const METHODS = ['stellar_signXDR', 'stellar_signMessage']
/** Freighter was renamed Varial. The app kept its old link name. */
const OPEN = 'freighterwallet://'
const MINUTES = 5

type Session = {topic: string; expiry: number; namespaces: Record<string, {accounts: string[]}>}
/** The few parts of WalletConnect's client that are used here. */
export type Link = {
  connect(ask: object): Promise<{uri?: string; approval(): Promise<Session>}>
  request<T>(ask: {topic: string; chainId: string; request: {method: string; params: object}}): Promise<T>
  disconnect(ask: {topic: string; reason: {code: number; message: string}}): Promise<void>
  session: {getAll(): Session[]}
}
type Surroundings = {start(): Promise<Link>; open(url: string): Promise<unknown>}

const accountOf = (session: Session) => session.namespaces.stellar?.accounts[0]?.split(':')[2]
const fromBase64 = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0))
const refused = (reason: unknown) => {
  const {message = '', code} = (reason ?? {}) as {message?: string; code?: number}
  return code === 5000 || code === 4001 || /reject|declin|denied/i.test(message)
    ? new Error('You said no in Freighter, so nothing happened')
    : /network|chain/i.test(message) ? new Error('Switch Freighter to Test Net, then try again')
      : new Error('Freighter did not answer. Open it, unlock it, then try again')
}
const inTime = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('No answer')), MINUTES * 60_000) })])
    .finally(() => clearTimeout(timer))
}

/** Freighter's own phone app, reached through WalletConnect. Its keys never leave it. */
export function freighterPhone({start, open}: Surroundings): WalletApp {
  let started: Promise<Link> | null = null
  const link = () => {
    started ??= start().catch(() => {
      started = null
      throw new Error('Could not reach WalletConnect. Check the internet and try again')
    })
    return started
  }
  const show = (url: string) => open(url).catch(() => {
    throw new Error('Freighter is not on this phone. Install it from the Play Store (it is now called Varial), then try again')
  })
  const ask = async <T>(account: string, method: string, params: object): Promise<T> => {
    const client = await link()
    const session = client.session.getAll().filter(entry => accountOf(entry) === account && entry.expiry * 1000 > Date.now()).at(-1)
    if (!session) throw new Error('Freighter is no longer connected. Connect it again on the Wallet page')
    const answer = client.request<T>({topic: session.topic, chainId: CHAIN, request: {method, params}})
    answer.catch(() => {})
    await show(OPEN)
    return inTime(answer).catch(reason => { throw refused(reason) })
  }
  return {
    async connect() {
      const client = await link()
      const {uri, approval} = await client.connect({
        optionalNamespaces: {stellar: {chains: [CHAIN], methods: METHODS, events: ['accountsChanged']}},
      }).catch(reason => { throw refused(reason) })
      if (!uri) throw new Error('Could not start the connection. Try again')
      const answer = approval()
      answer.catch(() => {})
      await show(`${OPEN}wc-redirect?uri=${encodeURIComponent(uri)}`)
      const account = accountOf(await inTime(answer).catch(reason => { throw refused(reason) }))
      if (!account) throw new Error('Freighter did not share an account. Try again')
      return account
    },
    async signText(account, text) {
      const {signature} = await ask<{signature: string}>(account, 'stellar_signMessage', {message: text})
      return toHex(fromBase64(signature))
    },
    async sign(account, transaction) {
      const {signedXDR} = await ask<{signedXDR: string}>(account, 'stellar_signXDR', {xdr: transaction})
      return signedXDR
    },
    async disconnect() {
      const client = await link()
      await Promise.all(client.session.getAll().map(({topic}) =>
        client.disconnect({topic, reason: {code: 6000, message: 'The owner disconnected'}}).catch(() => {})))
    },
  }
}

/** Loaded only when someone picks Freighter, because the client is large. */
export async function startWalletConnect(projectId: string): Promise<Link> {
  const {SignClient} = await import('@walletconnect/sign-client') as {SignClient: typeof Client}
  return await SignClient.init({
    projectId, logger: 'silent',
    metadata: {
      name: 'Airclasp', description: 'Pay with your hand, even offline', url: 'https://github.com/Cjay-Cyber-2/airclasp',
      icons: [], redirect: {native: 'airclasp://'},
    },
  }) as unknown as Link
}
