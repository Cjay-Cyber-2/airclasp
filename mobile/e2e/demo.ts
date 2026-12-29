// Drives the built browser edition the way a person would.
//   node e2e/demo.ts            real Stellar test network, start to finish
//   node e2e/demo.ts --offline  phones are given a made-up reserve, so no internet is used
//   HAND_VIDEO=hand.y4m node e2e/demo.ts --offline --camera
//                               also pays with "My camera". The video plays as the webcam and
//                               loops: an open palm, then a fist. Never commit one.
//   DARK=1                      with a video that starts dark: the screen must light up in all three scans
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {ed25519} from '@noble/curves/ed25519.js'
import {Keypair} from '@stellar/stellar-sdk'
import {chromium, type Locator, type Page} from 'playwright-core'
import {toHex} from '../src/core/bytes.ts'
import {sealPin} from '../src/core/pin.ts'

const offline = process.argv.includes('--offline')
const handVideo = process.argv.includes('--camera') ? process.env.HAND_VIDEO : undefined
assert.ok(!process.argv.includes('--camera') || handVideo, 'Set HAND_VIDEO to a .y4m file')
const shots = process.env.SHOTS ?? 'e2e/shots'
const port = Number(process.env.PORT ?? 4210)
rmSync(shots, {recursive: true, force: true})
mkdirSync(shots, {recursive: true})
const server = spawn(process.execPath, ['scripts/serve.mjs', 'dist'], {env: {...process.env, PORT: String(port)}, stdio: 'ignore'})
const args = handVideo ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${handVideo}`] : []
const browser = await chromium.launch(process.env.CHROME
  ? {executablePath: process.env.CHROME, args: ['--no-sandbox', ...args]} : {channel: 'chrome', args})
const page = await browser.newPage({viewport: {width: 1100, height: 1180}})
const problems: string[] = []
page.on('pageerror', error => problems.push(error.message))

const phone = (name: string) => page.getByRole('region', {name})
const payer = phone('Cjay’s phone')
const payee = phone('Ada’s phone')
const press = (where: Page | Locator, name: string) => where.getByRole('button', {name, exact: true}).click()
const see = (where: Page | Locator, text: string | RegExp, timeout = 10_000) =>
  where.getByText(text).first().waitFor({state: 'visible', timeout})
/** The screen lights the hand, and is still lit later in the same scan. */
const lights = async (where: Locator, name: string) => {
  if (!process.env.DARK) return
  await see(where, /your screen is lighting your hand/, 30_000)
  await snap(`dark-${name}`)
}
let shot = 0
const snap = (name: string) => page.screenshot({path: `${shots}/${String(++shot).padStart(2, '0')}-${name}.png`})
const internet = (owner: string) => page.getByRole('switch', {name: `${owner} internet`}).click()
const type = async (where: Locator, amount: string) => { for (const key of amount) await press(where, key === '.' ? 'Decimal point' : key) }

const PIN = '1234'

/** Ada asks, Cjay finds Ada, checks it and types the PIN. Stops at Cjay's camera step. */
async function meet(amount: string) {
  await press(payee, 'Receive')
  await type(payee, amount)
  await press(payee, 'Ask for it')
  await see(payee, 'Waiting for them to pay')
  await press(payer, 'Send')
  await type(payer, amount)
  await press(payer, 'Find them')
  await snap('nearby')
  await payer.getByRole('button', {name: /^Ada, /}).click()
  await see(payer, 'Check the payment')
  await snap('review')
  await press(payer, 'Continue')
  await see(payer, 'Enter your PIN')
  await snap('pin')
  await type(payer, PIN)
  await see(payer, 'Show your open palm')
}
async function pay(amount: string) {
  await meet(amount)
  await press(payer, 'Show it, then close it')
  await see(payer, 'It’s in your hand')
  await snap('in-your-hand')
  await press(payee, 'Show the fist, then open it')
  await page.waitForTimeout(850)
  await snap('open-hand')
  await see(payer, 'Sent to Ada')
  await see(payee, 'Payment received')
  await page.waitForTimeout(400)
  await snap('received')
}

/** The same payment with a hand in front of the webcam. Nothing is pressed at the hand steps. */
async function payByCamera() {
  await page.getByRole('radio', {name: 'My camera'}).click()
  await see(page, 'Your own hand works like it does in the app')
  await press(payer, 'Send')
  await see(payer, 'Teach it your palm')
  await press(payer, 'Read my palm')
  await see(payer, 'Learning your palm')
  await lights(payer, 'teach')
  await payer.getByLabel('1 of 3 looks done').waitFor({timeout: 60_000})
  // The picture is bright again by now, and the light must not have gone out.
  if (process.env.DARK) await see(payer, /your screen is lighting your hand/, 300)
  await snap('camera-teach')
  await see(payer, 'USDC ready to pay offline', 60_000)
  await payer.getByRole('button', {name: 'Back'}).click()
  await press(payee, 'Receive')
  await type(payee, '3')
  await press(payee, 'Ask for it')
  await press(payer, 'Send')
  await type(payer, '3')
  await press(payer, 'Find them')
  await payer.getByRole('button', {name: /^Ada, /}).click()
  await press(payer, 'Continue')
  await type(payer, PIN)
  await lights(payer, 'grab')
  await see(payer, 'Now close your hand', 60_000)
  await snap('camera-grab')
  await see(payer, 'It’s in your hand', 60_000)
  await lights(payee, 'release')
  await see(payee, 'Now open your hand', 60_000)
  await snap('camera-release')
  await see(payer, 'Sent to Ada', 60_000)
  await see(payee, 'Payment received')
  await snap('camera-received')
  await press(payer, 'Done')
  await press(payee, 'Done')

  // Cjay's phone now knows a real palm, so the drawn stranger is refused by that one too.
  await page.getByRole('radio', {name: 'A stranger’s hand'}).click()
  await meet('2')
  await press(payer, 'Show it, then close it')
  await see(payer, 'That palm didn’t match')
  await press(payer, 'Cancel')
  await press(payee, 'Close')
  // Going back to the drawn hand teaches it again, and the payment works at once.
  await page.getByRole('radio', {name: 'Drawn hand'}).click()
  await see(payer, 'Ready to pay offline')
  await pay('2')
  await press(payer, 'Done')
  await press(payee, 'Done')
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
    version: 1, name, kind: 'airclasp', receiveProof: '', xlmBalance: '10000000000', account: account(secret), walletBalance: '1000000000', listings: [reserve], syncedAtMs: now,
    reserve: name === 'Cjay' ? reserve : null, outgoing: [], incoming: [],
  })
  const pin = sealPin(PIN, new Uint8Array(16).fill(4))
  await page.evaluate(entries => entries.forEach(([key, value]) => localStorage.setItem(`airclasp:${key}`, value)), [
    ['payer:wallet', wallet('Cjay', cjay)], ['payer:secret:account', toHex(cjay)], ['payer:secret:device', toHex(device)], ['payer:secret:pin', pin], ['payee:secret:pin', pin],
    ['payee:wallet', wallet('Ada', ada)], ['payee:secret:account', toHex(ada)],
  ])
  await page.reload()
}

try {
  await page.waitForTimeout(500)
  await page.goto(`http://localhost:${port}`)
  await see(payer, 'Pay with your hand.')
  await snap('welcome')
  // First run: a name, a PIN typed twice, then the wallet choice.
  await press(payer, 'Get started')
  await payer.getByLabel('Your name').fill('Cjay')
  await press(payer, 'Continue')
  await type(payer, PIN)
  await see(payer, 'Type it once more')
  await type(payer, '9999')
  await see(payer, 'That is not the same PIN')
  await type(payer, PIN)
  await see(payer, 'Connect a wallet')
  await snap('connect-a-wallet')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  if (offline) {
    await page.route(/stellar\.org/, route => route.abort())
    await seed()
    await see(payer, 'Ready to pay offline')
    await press(payer, 'Send')
    await see(payer, 'Teach it your palm')
    await snap('teach')
    await press(payer, 'Read my palm')
    await press(payer, 'Show the drawn hand')
    await see(payer, 'USDC ready to pay offline')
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
  await see(payer, 'Paying still works')
  const calls: string[] = []
  page.on('request', request => { if (!request.url().startsWith(`http://localhost:${port}`) && request.url().startsWith('http')) calls.push(request.url()) })
  await page.waitForTimeout(offline ? 0 : 3000)
  calls.length = 0
  await snap('home')

  await pay('15')
  assert.deepEqual(calls, [], 'the payment used the internet')
  await press(payer, 'Done')
  await see(payer, '85.00')

  // The other pages open and say something.
  for (const [tab, text] of [['Activity', 'Sent'], ['Wallet', 'All your money'], ['Settings', 'Change PIN']]) {
    await payer.getByRole('tab', {name: tab, exact: true}).click()
    await see(payer, text)
    await snap(tab.toLowerCase())
  }
  await payer.getByRole('tab', {name: 'Home', exact: true}).click()

  // A stranger's hand never sends anything.
  await press(payee, 'Done')
  await page.getByRole('radio', {name: 'A stranger’s hand'}).click()
  await meet('10')
  await press(payer, 'Show it, then close it')
  await see(payer, 'That palm didn’t match')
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
  await see(payer, 'It’s in your hand')
  await page.getByRole('radio', {name: 'A stranger’s hand'}).click()
  await press(payee, 'Show the fist, then open it')
  await see(payee, 'That hand didn’t match. Try once more')
  await see(payer, 'Nothing was sent')
  await snap('release-refused')
  await press(payer, 'Cancel')
  await see(payee, 'The payer cancelled')
  await press(payee, 'Close')
  await payer.getByRole('button', {name: 'Back'}).click()
  await payer.getByRole('button', {name: 'Back'}).click()
  await page.getByRole('radio', {name: 'Drawn hand'}).click()
  await see(payer, '85.00')
  await see(payee, '15.00 USDC on its way')

  // More than the reserve holds cannot even look for a recipient.
  await press(payer, 'Send')
  await type(payer, '86')
  assert.ok(await payer.getByRole('button', {name: 'Find them'}).isDisabled())
  await payer.getByRole('button', {name: 'Back'}).click()
  await see(payer, '85.00')

  if (handVideo) await payByCamera()

  if (!offline) {
    await internet('Ada’s phone')
    await see(payee, 'Settled on Stellar', 90_000)
    await payee.getByRole('button', {name: /^Cjay, Settled/}).click()
    await see(payee, 'View on Stellar')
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
