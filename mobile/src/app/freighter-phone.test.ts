import {test} from 'node:test'
import assert from 'node:assert/strict'
import {explainSilence, freighterPhone, reachableRelay, type Link} from './freighter-phone.ts'
import {walletWait} from './wallet-wait.ts'

const ACCOUNT = 'GACCOUNT'
function wallet(answer: (method: string) => Promise<unknown>) {
  const opened: string[] = []
  const asked: unknown[] = []
  const sessions: {topic: string; expiry: number; namespaces: Record<string, {accounts: string[]}>; peer: {metadata: {redirect: {native: string}}}}[] = []
  const link: Link = {
    connect: async () => ({uri: 'wc:abc@2?relay=x&key=y', approval: async () => {
      const session = {topic: 't', expiry: Date.now() / 1000 + 60, namespaces: {stellar: {accounts: [`stellar:testnet:${ACCOUNT}`]}}, peer: {metadata: {redirect: {native: 'freighterwallet://'}}}}
      sessions.push(session)
      return session
    }}),
    request: async <T>(ask: {request: {method: string}}) => { asked.push(ask); return await answer(ask.request.method) as T },
    disconnect: async () => void sessions.pop(),
    session: {getAll: () => sessions},
  }
  return {app: freighterPhone({start: async () => link, open: async url => void opened.push(url)}), opened, asked}
}

test('opens Freighter with the pairing link, then asks it to sign', async () => {
  const {app, opened, asked} = wallet(async method => method === 'stellar_signXDR' ? {signedXDR: 'SIGNED'} : {signature: 'AQID'})
  assert.equal(await app.connect(), ACCOUNT)
  assert.equal(opened[0], 'freighterwallet://wc-redirect?uri=wc%3Aabc%402%3Frelay%3Dx%26key%3Dy')
  assert.equal(await app.sign(ACCOUNT, 'XDR'), 'SIGNED')
  assert.equal(await app.signText(ACCOUNT, 'hello'), '010203')
  assert.deepEqual(asked[0], {topic: 't', chainId: 'stellar:testnet', request: {method: 'stellar_signXDR', params: {xdr: 'XDR'}}})
  await app.disconnect()
  await assert.rejects(app.sign(ACCOUNT, 'XDR'), /no longer connected/)
})

test('opens the wallet once the question is sent, and listens again when the person comes back', async () => {
  let answer = (_: unknown) => {}
  const tells = new Set<(sent: {topic: string}) => void>()
  let back = () => {}
  let woken = 0
  const opened: string[] = []
  const session = {topic: 't', expiry: 9e9, namespaces: {stellar: {accounts: [`stellar:testnet:${ACCOUNT}`]}}, peer: {metadata: {redirect: {native: 'wallet://'}}}}
  const app = freighterPhone({
    start: async () => ({
      session: {getAll: () => [session]}, request: () => new Promise(resolve => { answer = resolve }),
      on: (_: string, tell: (sent: {topic: string}) => void) => tells.add(tell), off: (_: string, tell: (sent: {topic: string}) => void) => tells.delete(tell),
      wake: async () => { woken++; answer({signedXDR: 'SIGNED'}) },
    }) as unknown as Link,
    open: async url => void opened.push(url), onReturn: tell => { back = tell; return () => { back = () => {} } },
  })
  const signing = app.sign(ACCOUNT, 'XDR')
  await new Promise(setImmediate)
  assert.deepEqual(opened, [])
  tells.forEach(tell => tell({topic: 't'}))
  await new Promise(setImmediate)
  assert.deepEqual(opened, ['wallet://'])
  back()
  assert.equal(await signing, 'SIGNED')
  assert.equal(woken, 1)
  back()
  assert.equal(woken, 1)
})

test('a refusal and a missing app are said plainly', async () => {
  const {app} = wallet(async () => { throw {code: 5000, message: 'User rejected'} })
  await app.connect()
  await assert.rejects(app.sign(ACCOUNT, 'XDR'), /You said no/)
  const none = freighterPhone({start: async () => ({
    connect: async () => ({uri: 'wc:a', approval: () => new Promise(() => {})}),
  }) as unknown as Link, open: async () => { throw new Error('No activity') }})
  await assert.rejects(none.connect(), /not on this phone/)
})

test('says why when WalletConnect cannot be reached, and lets the person stop', async () => {
  const silent = {connect: () => new Promise(() => {})} as unknown as Link
  const opened: string[] = []
  const app = freighterPhone({start: async () => silent, open: async url => void opened.push(url), explain: async () => 'Blocked here', reachLimit: 20})
  await assert.rejects(app.connect(), /Blocked here/)
  const patient = freighterPhone({start: async () => silent, open: async () => {}})
  const trying = patient.connect()
  walletWait.get()!.cancel()
  await assert.rejects(trying, /Stopped/)
  assert.equal(walletWait.get(), null)
  assert.deepEqual(opened, [])
})

test('a line that stays silent is replaced by a new one without asking the person', async () => {
  let starts = 0
  const good = {connect: async () => ({uri: 'wc:b', approval: async () => ({namespaces: {stellar: {accounts: [`stellar:testnet:${ACCOUNT}`]}}})})}
  const app = freighterPhone({
    start: async () => (starts++ ? good : {connect: () => new Promise(() => {})}) as unknown as Link,
    open: async () => {}, explain: async () => 'Blocked here', reachLimit: 20,
  })
  assert.equal(await app.connect(), ACCOUNT)
  assert.equal(starts, 2)
})

test('any wallet can be asked, and its app can be opened again', async () => {
  const {app, opened} = wallet(async () => ({}))
  const stop = walletWait.subscribe(() => walletWait.get()?.again?.())
  assert.equal(await app.connect(true), ACCOUNT)
  stop()
  assert.deepEqual(opened, ['wc:abc@2?relay=x&key=y', 'wc:abc@2?relay=x&key=y'])
})

test('uses the WalletConnect address that replies, and spots a wrong clock', async () => {
  const at = Date.UTC(2026, 11, 29)
  const replies = (blocked: RegExp) => async (url: string) => {
    if (blocked.test(url)) throw new Error('blocked')
    return {headers: {get: () => new Date(at).toUTCString()}}
  }
  assert.equal((await reachableRelay(replies(/never/)))?.host, 'relay.walletconnect.org')
  assert.equal((await reachableRelay(replies(/org/)))?.host, 'relay.walletconnect.com')
  assert.equal(await reachableRelay(replies(/./)), null)
  assert.match(await explainSilence(replies(/./), at), /cannot reach WalletConnect/)
  assert.match(await explainSilence(replies(/never/), at + 3_600_000), /clock is wrong/)
  assert.match(await explainSilence(replies(/never/), at), /in time/)
})
