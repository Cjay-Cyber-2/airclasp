// Drives the built browser edition the way a person would.
//   node e2e/demo.ts            real Stellar test network, start to finish
//   node e2e/demo.ts --offline  phones are given a made-up reserve, so no internet is used
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync, writeFileSync} from 'node:fs'
import {ed25519} from '@noble/curves/ed25519.js'
import {Keypair} from '@stellar/stellar-sdk'
import {chromium, type Locator, type Page} from 'playwright-core'
import {toHex} from '../src/core/bytes.ts'

const offline = process.argv.includes('--offline')
const shots = process.env.SHOTS ?? 'e2e/shots'
const port = 4210
mkdirSync(shots, {recursive: true})
const server = spawn(process.execPath, ['scripts/serve.mjs', 'dist'], {env: {...process.env, PORT: String(port)}, stdio: 'ignore'})
const browser = await chromium.launch(process.env.CHROME
  ? {executablePath: process.env.CHROME, args: ['--no-sandbox']} : {channel: 'chrome'})
const page = await browser.newPage({viewport: {width: 1100, height: 1180}})
const problems: string[] = []
page.on('pageerror', error => problems.push(error.message))

const phone = (name: string) => page.getByRole('region', {name})
const payer = phone('Cjay’s phone')
const payee = phone('Ada’s phone')
const press = (where: Page | Locator, name: string) => where.getByRole('button', {name, exact: true}).click()
const see = (where: Page | Locator, text: string | RegExp, timeout = 10_000) =>
  where.getByText(text).first().waitFor({state: 'visible', timeout})
let shot = 0
const snap = (name: string) => page.screenshot({path: `${shots}/${String(++shot).padStart(2, '0')}-${name}.png`})
const internet = (owner: string) => page.getByRole('switch', {name: `${owner} internet`}).click()
const type = async (where: Locator, amount: string) => { for (const key of amount) await press(where, key === '.' ? 'Decimal point' : key) }

/** Ada asks, Cjay finds Ada, reviews and authorizes. Stops at Cjay's camera step. */
async function meet(amount: string) {
  await press(payee, 'Receive')
  await type(payee, amount)
  await press(payee, 'Request')
  await see(payee, `Requesting ${amount}.00 USDC`)
  await press(payer, 'Send')
  await type(payer, amount)
  await press(payer, 'Find recipient')
  await snap('nearby')
  await payer.getByRole('button', {name: /^Ada, /}).click()
  await see(payer, 'Review payment')
  await snap('review')
  await press(payer, 'Authorize')
  await press(payer, 'Unlock')
  await see(payer, 'Open your palm')
}
async function pay(amount: string) {
  await meet(amount)
  await press(payer, 'Show it, then close it')
  await see(payer, 'Ready to send to Ada')
  await snap('ready-to-send')
  await press(payee, 'Show the fist, then open it')
  await page.waitForTimeout(850)
  await snap('open-hand')
  await see(payer, 'Sent to Ada')
  await see(payee, 'Received offline')
  await page.waitForTimeout(400)
  await snap('received')
}

async function seed() {
  const [cjay, ada, device] = [1, 2, 3].map(fill => new Uint8Array(32).fill(fill))
  const account = (secret: Uint8Array) => Keypair.fromRawEd25519Seed(secret).publicKey()
  const now = Date.now()
  const reserve = {
    id: '1', owner: account(cjay), deviceKey: toHex(ed25519.getPublicKey(device)), deposited: '1000000000', remaining: '1000000000',
    expiresAt: Math.floor(now / 1000) + 6 * 86400, claimDeadline: Math.floor(now / 1000) + 9 * 86400, closed: false, overdrafts: 0,
  }
  const wallet = (name: string, secret: Uint8Array) => JSON.stringify({
    version: 1, name, account: account(secret), walletBalance: '1000000000', listings: [reserve], syncedAtMs: now,
    reserve: name === 'Cjay' ? reserve : null, outgoing: [], incoming: [],
  })
  await page.evaluate(entries => entries.forEach(([key, value]) => localStorage.setItem(`airclasp:${key}`, value)), [
    ['payer:wallet', wallet('Cjay', cjay)], ['payer:secret:account', toHex(cjay)], ['payer:secret:device', toHex(device)],
    ['payee:wallet', wallet('Ada', ada)], ['payee:secret:account', toHex(ada)],
  ])
  await page.reload()
}

try {
  await page.waitForTimeout(500)
  await page.goto(`http://localhost:${port}`)
  await see(payer, 'Money in your hands.')
  await snap('welcome')
  if (offline) {
    await page.route(/stellar\.org/, route => route.abort())
    await seed()
    await see(payer, 'Offline reserve')
    await press(payer, 'Send')
    await see(payer, 'Teach it your palm')
    await snap('teach')
    await press(payer, 'Read my palm')
    await press(payer, 'Show the drawn hand')
    await press(payer, 'Unlock')
    await see(payer, 'Send nearby')
    await payer.getByRole('button', {name: 'Back'}).click()
  } else {
    await press(page, 'Set up both phones')
    await see(payer, '100.00', 180_000)
    await page.getByRole('button', {name: 'Set up both phones'}).waitFor({state: 'detached'})
    await page.getByRole('progressbar').first().waitFor({state: 'detached', timeout: 90_000})
    await page.getByRole('switch', {name: 'Ada’s phone internet'}).waitFor()
  }
  await internet('Cjay’s phone')
  await internet('Ada’s phone')
  await see(payer, 'Offline · last sync')
  const calls: string[] = []
  page.on('request', request => { if (!request.url().startsWith(`http://localhost:${port}`) && request.url().startsWith('http')) calls.push(request.url()) })
  await page.waitForTimeout(offline ? 0 : 3000)
  calls.length = 0
  await snap('home')

  await pay('15')
  assert.deepEqual(calls, [], 'the payment used the internet')
  await press(payer, 'Done')
  await see(payer, '85.00')

  // A stranger's hand never sends anything.
  await press(payee, 'Done')
  await page.getByRole('radio', {name: 'A stranger’s hand'}).click()
  await meet('10')
  await press(payer, 'Show it, then close it')
  await see(payer, 'Palm didn’t match')
  await snap('stranger')
  await press(payer, 'Cancel')
  await see(payee, 'The payer cancelled')
  await press(payee, 'Close')
  await payer.getByRole('button', {name: 'Back'}).click()
  await payer.getByRole('button', {name: 'Back'}).click()
  await page.getByRole('radio', {name: 'Drawn hand'}).click()

  // The owner's grab cannot be completed by a stranger at the recipient.
  await meet('5')
  await press(payer, 'Show it, then close it')
  await see(payer, 'Ready to send to Ada')
  await page.getByRole('radio', {name: 'A stranger’s hand'}).click()
  await press(payee, 'Show the fist, then open it')
  await see(payee, 'That hand didn’t match')
  await see(payer, 'Nothing was sent')
  await snap('release-refused')
  await press(payer, 'Cancel')
  await see(payee, 'The payer cancelled')
  await press(payee, 'Close')
  await payer.getByRole('button', {name: 'Back'}).click()
  await payer.getByRole('button', {name: 'Back'}).click()
  await page.getByRole('radio', {name: 'Drawn hand'}).click()
  await see(payer, '85.00')
  await see(payee, '15.00 USDC')

  // More than the reserve holds cannot even look for a recipient.
  await press(payer, 'Send')
  await type(payer, '86')
  assert.ok(await payer.getByRole('button', {name: 'Find recipient'}).isDisabled())
  await payer.getByRole('button', {name: 'Back'}).click()
  await see(payer, '85.00')

  if (!offline) {
    await internet('Ada’s phone')
    await see(payee, 'Settled on Stellar', 90_000)
    await payee.getByRole('button', {name: /^Cjay, Settled/}).click()
    await see(payee, 'View transaction')
    await snap('settled')
    await internet('Cjay’s phone')
    await see(payer, 'Settled on Stellar', 90_000)
    await snap('both-settled')
    const wallet = JSON.parse(await page.evaluate(() => localStorage.getItem('airclasp:payee:wallet')!))
    const {tx, amount, status, from} = wallet.incoming[0]
    writeFileSync(`${shots}/result.json`, JSON.stringify({ranAt: new Date().toISOString(), status, amount, from, to: wallet.account, tx}, null, 2) + '\n')
    console.log('Settled on Stellar:', tx)
  }
  await page.setViewportSize({width: 390, height: 844})
  await snap('narrow')
  assert.deepEqual(problems, [])
  console.log('The browser edition works from start to finish.')
} catch (error) {
  await snap('failure')
  console.error(problems)
  throw error
} finally {
  await browser.close()
  server.kill()
}
