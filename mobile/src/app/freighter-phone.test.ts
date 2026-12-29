import {test} from 'node:test'
import assert from 'node:assert/strict'
import {freighterPhone, type Link} from './freighter-phone.ts'

const ACCOUNT = 'GACCOUNT'
function wallet(answer: (method: string) => Promise<unknown>) {
  const opened: string[] = []
  const asked: unknown[] = []
  const sessions: {topic: string; expiry: number; namespaces: Record<string, {accounts: string[]}>}[] = []
  const link: Link = {
    connect: async () => ({uri: 'wc:abc@2?relay=x&key=y', approval: async () => {
      const session = {topic: 't', expiry: Date.now() / 1000 + 60, namespaces: {stellar: {accounts: [`stellar:testnet:${ACCOUNT}`]}}}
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

test('a refusal and a missing app are said plainly', async () => {
  const {app} = wallet(async () => { throw {code: 5000, message: 'User rejected'} })
  await app.connect()
  await assert.rejects(app.sign(ACCOUNT, 'XDR'), /You said no/)
  const none = freighterPhone({start: async () => ({
    connect: async () => ({uri: 'wc:a', approval: () => new Promise(() => {})}),
  }) as unknown as Link, open: async () => { throw new Error('No activity') }})
  await assert.rejects(none.connect(), /not on this phone/)
})
