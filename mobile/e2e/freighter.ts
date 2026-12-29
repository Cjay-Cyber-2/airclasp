// Pays between two Freighter accounts on the real Stellar test network, in the browser edition.
//   node e2e/freighter.ts
// The Freighter extension itself is NOT installed here. A stand-in answers the same page messages the extension
// answers, with throwaway test keys, so this checks Airclasp's side of the connection and the money, not Freighter.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {Keypair, Networks, TransactionBuilder} from '@stellar/stellar-sdk'
import {chromium, type Locator, type Page} from 'playwright-core'


const shots = process.env.SHOTS ?? 'e2e/shots-freighter'
const port = 4211
rmSync(shots, {recursive: true, force: true})
mkdirSync(shots, {recursive: true})
const server = spawn(process.execPath, ['scripts/serve.mjs', 'dist'], {env: {...process.env, PORT: String(port)}, stdio: 'ignore'})
const browser = await chromium.launch(process.env.CHROME
  ? {executablePath: process.env.CHROME, args: ['--no-sandbox']} : {channel: 'chrome'})
const page = await browser.newPage({viewport: {width: 1100, height: 1180}})

const keys = {cjay: Keypair.random(), ada: Keypair.random()}
let selected = keys.cjay
const asked: string[] = []
const keyOf = (address?: string) => Object.values(keys).find(key => key.publicKey() === address) ?? selected

/** What the extension would answer after its owner pressed yes. */
await page.exposeFunction('standIn', (ask: {type: string; transactionXdr: string; blob: string; accountToSign?: string}) => {
  const key = keyOf(ask.accountToSign)
  asked.push(ask.type)
  switch (ask.type) {
    case 'REQUEST_CONNECTION_STATUS': return {isConnected: true}
    case 'REQUEST_ACCESS': return {publicKey: selected.publicKey()}
    case 'REQUEST_NETWORK_DETAILS': return {networkDetails: {network: 'TESTNET', networkUrl: '', networkPassphrase: Networks.TESTNET}}
    case 'SUBMIT_BLOB': return {signedBlob: Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${ask.blob}`).digest())).toString('base64'), signerAddress: key.publicKey()}
    case 'SUBMIT_TRANSACTION': {
      const tx = TransactionBuilder.fromXDR(ask.transactionXdr, Networks.TESTNET)
      tx.sign(key)
      return {signedTransaction: tx.toXDR(), signerAddress: key.publicKey()}
    }
    default: return {apiError: {code: -1, message: `The stand-in does not know ${ask.type}`}}
  }
})
await page.addInitScript(() => {
  window.addEventListener('message', async ({data}) => {
    if (data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return
    const answer = await (window as unknown as {standIn(ask: unknown): Promise<object>}).standIn(data)
    window.postMessage({source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: data.messageId, ...answer}, location.origin)
  })
})

const payer = page.getByRole('region', {name: 'Cjay’s phone'})
const payee = page.getByRole('region', {name: 'Ada’s phone'})
const press = (where: Page | Locator, name: string | RegExp) => where.getByRole('button', {name, exact: true}).click()
const see = (where: Page | Locator, text: string | RegExp, timeout = 15_000) => where.getByText(text).first().waitFor({state: 'visible', timeout})
const type = async (where: Locator, digits: string) => { for (const key of digits) await press(where, key) }
let shot = 0
const snap = (name: string) => page.screenshot({path: `${shots}/${String(++shot).padStart(2, '0')}-${name}.png`})
const internet = (owner: string) => page.getByRole('switch', {name: `${owner} internet`}).click()

async function connect(where: Locator, name: string, key: Keypair) {
  selected = key
  await press(where, 'Get started')
  await where.getByLabel('Your name').fill(name)
  await press(where, 'Continue')
  await type(where, '1234')
  await see(where, 'Type it once more')
  await type(where, '1234')
  await see(where, 'Connect a wallet')
  await press(where, /^Freighter/)
  await see(where, `Hi, ${name}`, 120_000)
}

try {
  await page.goto(`http://localhost:${port}`)
  await connect(payer, 'Cjay', keys.cjay)
  await connect(payee, 'Ada', keys.ada)
  await snap('both-connected')
  await payer.getByRole('tab', {name: 'Wallet', exact: true}).click()
  await see(payer, 'Freighter')
  await snap('wallet')
  await payer.getByRole('tab', {name: 'Home', exact: true}).click()

  await press(payer, 'Set money aside')
  await type(payer, '40')
  await press(payer, 'Set aside')
  await see(payer, 'Set aside. You can pay offline now', 120_000)
  await press(payer, 'Done')
  await press(payer, 'Send')
  await press(payer, 'Read my palm')
  await press(payer, 'Show the drawn hand')
  await see(payer, 'USDC ready to pay offline')
  await payer.getByRole('button', {name: 'Back'}).click()
  await press(payee, 'Sync now')
  await payee.getByText('Up to date').waitFor({timeout: 60_000})
  await page.waitForTimeout(1500)

  await internet('Cjay’s phone')
  await internet('Ada’s phone')
  const before = asked.length
  await press(payee, 'Receive')
  await type(payee, '15')
  await press(payee, 'Ask for it')
  await press(payer, 'Send')
  await type(payer, '15')
  await press(payer, 'Find them')
  await payer.getByRole('button', {name: /^Ada, /}).click()
  await press(payer, 'Continue')
  await see(payer, 'Enter your PIN')
  await type(payer, '1234')
  await press(payer, 'Show it, then close it')
  await see(payer, 'It’s in your hand')
  await press(payee, 'Show the fist, then open it')
  await see(payee, 'Payment received')
  await see(payer, 'Sent to Ada')
  assert.equal(asked.length, before, 'Freighter was asked for something while offline')
  await snap('paid-offline')

  await press(payee, 'Done')
  await internet('Ada’s phone')
  await see(payee, 'Settled on Stellar', 90_000)
  await snap('settled')
  const wallet = JSON.parse(await page.evaluate(() => localStorage.getItem('airclasp:payee:wallet')!))
  const {tx, amount, status, from} = wallet.incoming[0]
  assert.equal(wallet.account, keys.ada.publicKey())
  assert.equal(from, keys.cjay.publicKey())
  assert.equal(asked.filter(ask => ask === 'SUBMIT_TRANSACTION').length, 3, 'two accounts take test USDC, one sets money aside')
  writeFileSync(`${shots}/result.json`, JSON.stringify({ranAt: new Date().toISOString(), wallet: 'stand-in for the Freighter extension', status, amount, from, to: wallet.account, tx}, null, 2) + '\n')
  console.log('Paid between two Freighter accounts and settled:', tx)
} catch (error) {
  await snap('failure')
  console.error(asked)
  throw error
} finally {
  await browser.close()
  server.kill()
}
