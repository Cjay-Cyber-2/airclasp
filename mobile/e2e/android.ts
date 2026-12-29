// Drives the Android test build on two emulators that share a virtual Bluetooth radio.
// Everything is real except the hand, which is drawn: Bluetooth, secure storage, Stellar testnet.
//   CHECK=camera uses one emulator and stops once the app's camera palm reader is looking for a hand.
//   CHECK=freighter uses one emulator and connects a wallet through WalletConnect, with a stand-in for Freighter.
//   APK=app.apk PAYER=emulator-5554 PAYEE=emulator-5556 node e2e/android.ts
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {promisify} from 'node:util'
import {rpc, scValToNative} from '@stellar/stellar-sdk'
import deployment from '../src/deployment.json' with {type: 'json'}
import {pairingIn, standInWallet} from './stand-in-wallet.ts'

const run = promisify(execFile)
const {APK, PAYER = 'emulator-5554', PAYEE = 'emulator-5556', SHOTS = 'e2e/shots', CHECK = 'pay'} = process.env
const APP = 'app.airclasp'
const PIN = '1234'
rmSync(SHOTS, {recursive: true, force: true})
mkdirSync(SHOTS, {recursive: true})

type Item = {text: string; label: string; enabled: boolean; kind: string; x: number; y: number}
let shot = 0

type Wallet = Awaited<ReturnType<typeof standInWallet>>
class Emulator {
  readonly id: string
  readonly name: string
  constructor(id: string, name: string) { this.id = id; this.name = name }

  async adb(...args: string[]) {
    return (await run('adb', ['-s', this.id, ...args], {maxBuffer: 1 << 26, timeout: 300_000})).stdout
  }
  sh(command: string) { return this.adb('shell', command) }

  async screen(): Promise<Item[]> {
    const xml = await this.sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml; rm -f /sdcard/ui.xml').catch(() => '')
    const plain = (text = '') => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replaceAll('&amp;', '&')
    return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
      const read = (name: string) => plain(node.match(new RegExp(` ${name}="([^"]*)"`))?.[1])
      const [x1, y1, x2, y2] = (read('bounds').match(/\d+/g) ?? ['0', '0', '0', '0']).map(Number)
      return {text: read('text'), label: read('content-desc'), enabled: read('enabled') === 'true', kind: read('class'),
        x: (x1 + x2) / 2, y: (y1 + y2) / 2}
    })
  }

  async find(what: string | RegExp, timeout = 30_000): Promise<Item> {
    const fits = (text: string) => typeof what === 'string' ? text === what : what.test(text)
    const end = Date.now() + timeout
    let items: Item[] = []
    while (Date.now() < end) {
      items = await this.screen()
      // A slow emulator sometimes says that another app is not responding.
      const nag = items.find(item => item.text === 'Wait')
      if (nag) await this.tap(nag)
      const found = items.find(item => fits(item.label) || fits(item.text))
      if (found) return found
      await wait(300)
    }
    const shown = items.map(item => item.label || item.text).filter(Boolean).join(' | ')
    throw new Error(`${this.name}: did not see ${what}. On screen: ${shown}`)
  }
  tap({x, y}: Item) { return this.sh(`input tap ${x} ${y}`) }
  async press(...labels: (string | RegExp)[]) { for (const label of labels) await this.tap(await this.find(label)) }

  async type(amount: string) { await this.press(...[...amount].map(key => key === '.' ? 'Decimal point' : key)) }

  async picture(name: string) {
    const file = `${String(++shot).padStart(2, '0')}-${name}.png`
    await run('bash', ['-c', `adb -s ${this.id} exec-out screencap -p > "${SHOTS}/${file}"`])
    console.log(`${new Date().toISOString().slice(11, 19)} ${this.name}: ${name}`)
  }

  async internet(on: boolean) {
    const word = on ? 'enable' : 'disable'
    await this.sh(`svc wifi ${word}; svc data ${word}`)
    const end = Date.now() + 40_000
    const reach = () => this.sh('ping -c 1 -W 2 1.1.1.1 >/dev/null 2>&1; echo $?').then(code => code.trim() === '0', () => false)
    // GitHub's machines block ping, so "on" is checked by the app's own sync instead.
    if (!on) while (await reach()) { if (Date.now() > end) throw new Error(`${this.name} is still online`); await wait(1000) }
  }

  async install() {
    // Fewer pixels, because these phones draw without a graphics card.
    await this.sh('wm size 1080x2340; wm density 440')
    await this.sh('for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done')
    await this.sh('input keyevent 224; wm dismiss-keyguard')
    await wait(1500)
    await this.sh(`svc power stayon true; settings put system screen_off_timeout 1800000`)
    await this.sh('cmd bluetooth_manager enable || svc bluetooth enable')
    await this.adb('install', '-r', '-g', APK!)
    await this.adb('logcat', '-c')
    // An emulator that has only just started can drop the first launch.
    for (let tries = 0; tries < 5; tries++) {
      await this.sh(`am start -W -n ${APP}/.MainActivity`)
      await wait(3000)
      if ((await this.sh('dumpsys activity activities | grep -m1 ResumedActivity || true')).includes(APP)) return
    }
  }

  /** Android can only open a Freighter link when some app answers to it, so an empty one is installed. */
  async #approveInFreighter(wallet: Wallet, asks: number) {
    const end = Date.now() + 150_000
    while (wallet.asked.length < asks || Date.now() - wallet.lastAsk < 3000) {
      if (wallet.problem) throw wallet.problem
      if (Date.now() > end) throw new Error(`Airclasp asked Freighter for ${wallet.asked.length} things, not ${asks}: ${wallet.asked}`)
      if (!wallet.asked.length) {
        const link = (await this.sh('dumpsys activity activities')).match(/freighterwallet:\/\/wc-redirect\?uri=[^\s}]+/)?.[0]
        if (link) await wallet.pair(pairingIn(link)).catch(error => { if (!/already exists/i.test(String(error))) throw error })
      }
      await wait(1000)
    }
    await this.sh(`am start -n ${APP}/.MainActivity`)
  }
  async wentToWallet() { return (await this.sh('dumpsys activity activities')).includes('freighterwallet://wc-redirect') }
  async connectFreighter(wallet: Wallet) {
    await this.adb('install', '-r', process.env.STAND_IN!)
    // A phone whose internet cannot find WalletConnect must be told so, not left waiting.
    await this.sh('settings put global private_dns_specifier nowhere.invalid; settings put global private_dns_mode hostname')
    await wait(5000)
    await this.press(/^Varial/)
    await this.find(/cannot reach WalletConnect/, 60_000)
    await this.picture('wallet-blocked')
    await this.sh('settings put global private_dns_mode off')
    // The pretend phone needs a while to find its internet again after that.
    await wait(20_000)
    await this.press('MetaMask')
    await this.find(/doesn’t support Stellar/)
    await this.picture('wallet-list')
    await this.press(/^Varial/)
    for (let tries = 0; tries < 4; tries++) {
      // Until the wallet has opened, a person who reads that it did not work would press again.
      await wait(1500)
      const end = Date.now() + 100_000
      let failed = false
      while (!failed && Date.now() < end && !(await this.wentToWallet())) {
        failed = (await this.screen()).some(({text, label}) => /cannot reach WalletConnect|did not answer in time/.test(`${text} ${label}`))
        if (!failed) await wait(1000)
      }
      if (!failed) break
      console.log(`${this.name}: WalletConnect was not reached, pressing again`)
      await wait(5000)
      await this.press(/^Varial/)
    }
    // Connect, let this phone receive, then hold test USDC. Each one is a trip to the wallet and back.
    for (const asks of [1, 2, 3]) if (wallet.asked.length < asks) await this.#approveInFreighter(wallet, asks)
    await this.find('Teach it your palm', 180_000)
  }
  async approveInFreighter(wallet: Wallet) { await this.#approveInFreighter(wallet, wallet.asked.length + 1) }

  async setUp(wallet?: Wallet) {
    await this.install()
    await this.find('Get started', 150_000)
    await this.picture(`${this.name}-welcome`)
    await this.press('Get started', /^Your name$/)
    await wait(1500)
    await this.sh(`input text ${this.name}`)
    await this.find(this.name)
    await this.sh('input keyevent 4')
    await wait(1000)
    await this.press('Continue')
    await this.find('Choose a PIN')
    await this.type(PIN)
    await this.find('Type it once more')
    await this.type(PIN)
    await this.find('Connect a wallet')
    await this.picture(`${this.name}-wallets`)
    if (wallet) return this.connectFreighter(wallet)
    await this.press(/^Airclasp wallet/)
    await this.find('Teach it your palm', 180_000)
  }
}

/** Asks Stellar itself which transaction paid this phone. */
async function paidTransaction(suffix: string, amount: bigint) {
  const server = new rpc.Server(deployment.rpcUrl)
  const {sequence} = await server.getLatestLedger()
  const {events} = await server.getEvents({startLedger: sequence - 60, filters: [{type: 'contract', contractIds: [deployment.contract]}]})
  const paid = events.find(({topic, value}) => scValToNative(topic[0]) === 'paid'
    && String(scValToNative(topic[2])).endsWith(suffix) && scValToNative(value).amount === amount)
  assert.ok(paid, 'Stellar has no record of this payment')
  return paid.txHash
}

const payer = new Emulator(PAYER, 'Cjay')
const payee = new Emulator(PAYEE, 'Ada')
const phones = CHECK === 'pay' ? [payer, payee] : [payer]
const result: Record<string, unknown> = {ranAt: new Date().toISOString()}
async function pay() {
  await payer.press('Use a drawn hand', 'Show the drawn hand')
  await payer.find('Ready to pay offline', 60_000)
  await payer.picture('home-online')
  await payee.press('Not now')
  await payee.find('Ready to pay offline')

  await payer.press('Set money aside')
  await payer.type('50')
  await payer.press('Set aside')
  await payer.find('Enter your PIN')
  await payer.type(PIN)
  await payer.find('Set aside. You can pay offline now', 120_000)
  await payer.press('Done')

  for (const tab of ['Activity', 'Wallet', 'Settings']) {
    await payer.press(tab)
    await wait(1500)
    await payer.picture(tab.toLowerCase())
  }
  await payer.press('Home')

  await payee.press('Sync now')
  await payee.find('Up to date', 60_000)
  await wait(3000)
  await Promise.all([payer.internet(false), payee.internet(false)])
  await Promise.all([payer.find('Paying still works', 60_000), payee.find('Paying still works', 60_000)])
  result.bothOffline = true
  await payer.picture('home-offline')

  // Bluetooth starts off, so the app has to ask Android to turn it on.
  await payee.sh('cmd bluetooth_manager disable || svc bluetooth disable')
  await wait(4000)
  await payee.press('Receive')
  await payee.type('15')
  await payee.press('Ask for it')
  await payee.find(/turn on Bluetooth/, 30_000)
  await payee.picture('bluetooth-question')
  await payee.press(/^allow$/i)
  await payee.find('Waiting for them to pay', 60_000)
  result.bluetoothTurnedOnByApp = true
  await payee.picture('waiting')
  const payeeSuffix = (await payee.find(/^[A-Z2-7]{4}$/)).text
  await payer.press('Send')
  await payer.type('15')
  await payer.press('Find them')
  await payer.press(/^Ada, /)
  await payer.find('Check the payment')
  result.connectedOverBluetooth = true
  await payer.picture('check')
  await payer.press('Continue')
  await payer.find('Enter your PIN')
  await payer.picture('pin')
  await payer.type(PIN)
  await payer.press('Use a drawn hand')
  await payer.find('Show it, then close it')
  await payer.picture('sender-hand')
  await payer.press('Show it, then close it')
  await payer.find('It’s in your hand')
  await payer.picture('in-your-hand')
  await payee.press('Use a drawn hand', 'Show the fist, then open it')
  await payer.find('Sent to Ada', 40_000)
  await payee.find('Payment received', 40_000)
  await payer.picture('sent')
  await payee.picture('received')
  result.paidOffline = true

  // Nobody touches the phone here: it settles by itself once the internet is back.
  await payee.internet(true)
  await payee.find('Payment settled', 120_000)
  await payee.picture('settled')
  await payee.press('See receipt')
  await payee.find('View on Stellar')
  await payee.picture('receipt')
  result.settled = true
  result.tx = await paidTransaction(payeeSuffix, 150_000_000n)

  // With the internet on, nobody syncs and nobody waits: set more aside, pay, and it settles.
  await payer.internet(true)
  await payer.press('Done')
  await payer.find('Up to date', 60_000)
  await payer.press('Set money aside')
  await payer.type('10')
  await payer.press(/^(Set aside|Add)/)
  await payer.find('Enter your PIN')
  await payer.type(PIN)
  await payer.find('Set aside. You can pay offline now', 120_000)
  await payer.press('Done')
  await payee.press('Back')
  await payee.find('How much are they paying you?')
  await payee.type('40')
  await payee.press('Ask for it')
  await payee.find('Waiting for them to pay', 60_000)
  await payer.press('Send')
  await payer.type('40')
  await payer.press('Find them')
  await payer.press(/^Ada, /)
  await payer.press('Continue')
  await payer.find('Enter your PIN')
  await payer.type(PIN)
  await payer.press('Use a drawn hand', 'Show it, then close it')
  await payer.find('It’s in your hand')
  await payee.press('Use a drawn hand', 'Show the fist, then open it')
  await payee.find('Payment settled', 60_000)
  await payer.find('Payment settled', 60_000)
  await payee.picture('settled-online')
  result.settledOnline = true
  console.log('Two Android phones paid over Bluetooth, offline, and it settled on Stellar.')
}

async function freighter(wallet: Wallet) {
  result.connected = true
  await payer.press('Use a drawn hand', 'Show the drawn hand')
  await payer.find('Ready to pay offline', 60_000)
  await payer.press('Wallet')
  await payer.find('Varial (Freighter)')
  await payer.picture('wallet')
  await payer.press('Home', 'Set money aside')
  await payer.type('40')
  const approval = payer.approveInFreighter(wallet)
  await payer.press('Set aside')
  await approval
  await payer.find('Set aside. You can pay offline now', 120_000)
  await payer.picture('set-aside')
  result.setAside = true
  result.asked = wallet.asked
  console.log('The phone app connected a wallet through WalletConnect and set money aside with it.')
}

try {
  const wallet = CHECK === 'freighter' ? await standInWallet() : undefined
  if (wallet) result.wallet = 'stand-in for the Freighter app'
  await payer.setUp(wallet)
  if (CHECK === 'pay') await payee.setUp()

  await payer.press('Read my palm')
  if (CHECK === 'camera') {
    // The reader is real here. It has to open the camera, load its hand model and see no hand.
    await payer.find(/^Show your open palm/, 90_000)
    result.cameraReaderStarted = true
    await payer.picture('camera-reader')
    // The pretend phone's room is never dark, so a test button says it is. The rest is the app's own.
    const window = async () => (await payer.sh('dumpsys window windows')).split(/Window #\d+/).find(text => text.includes(`${APP}/${APP}.MainActivity`)) ?? ''
    const ordinary = await window()
    assert.match(ordinary, /KEEP_SCREEN_ON/, 'the screen may fall asleep during a scan')
    assert.doesNotMatch(ordinary, /sbrt=/)
    await payer.press('Pretend it is dark')
    await payer.find(/your screen is lighting your hand/)
    await wait(1000)
    assert.match(await window(), /sbrt=1\.0/, 'the screen is not at full brightness')
    result.screenLitTheHand = true
    await payer.picture('dark-room')
    // Leaving takes the camera away. Coming back has to open it again by itself.
    await payer.sh('input keyevent 3')
    await wait(3000)
    await payer.sh(`am start -n ${APP}/.MainActivity`)
    await wait(1000)
    await payer.picture('back-in-the-app')
    await payer.find(/^Show your open palm/, 90_000)
    await wait(4000)
    await payer.picture('camera-opened-again')
    result.cameraOpenedAgain = true
    // Cancelling during the first run goes on to Home. The palm can be taught later.
    await payer.press('Cancel')
    await payer.find('Ready to pay offline')
    await wait(1000)
    const after = await window()
    assert.doesNotMatch(after, /sbrt=/, 'the brightness was not given back')
    assert.doesNotMatch(after, /KEEP_SCREEN_ON/)
    result.brightnessGivenBack = true
  } else if (wallet) await freighter(wallet)
  else await pay()
} catch (error) {
  result.failed = String(error)
  await Promise.all(phones.map(phone => phone.picture(`failure-${phone.name}`).catch(() => {})))
  throw error
} finally {
  writeFileSync(`${SHOTS}/result.json`, JSON.stringify(result, null, 2) + '\n')
  for (const phone of phones) {
    const log = await phone.adb('logcat', '-d', '-v', 'time', 'ReactNativeJS:V', 'BluetoothGatt:D', 'BluetoothGattServer:D', 'BtGatt:D', 'chromium:I', '*:S').catch(String)
    console.log(`--- ${phone.name}\n${log.split('\n').slice(-60).join('\n')}`)
    // Why Android closed the app, if it did.
    console.log(`${await phone.sh(`dumpsys activity exit-info ${APP} | grep -E 'timestamp|reason|description|rss' | head -20; free -m; uptime`).catch(String)}`)
    console.log(await phone.adb('logcat', '-d', '-v', 'time', '-b', 'crash,events', 'am_crash:V', 'am_kill:V', 'am_anr:V', 'am_proc_died:V', 'AndroidRuntime:E', 'libc:F', 'DEBUG:F', '*:S').then(text => text.split('\n').slice(-60).join('\n'), String))
  }
}
assert.ok(result.settled || result.brightnessGivenBack || result.setAside)
process.exit(0)
