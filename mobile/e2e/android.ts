// Drives the Android test build on two emulators that share a virtual Bluetooth radio.
// Everything is real except the hand, which is drawn: Bluetooth, secure storage, screen lock, Stellar testnet.
//   CHECK=camera uses one emulator and stops once the app's camera palm reader is looking for a hand.
//   APK=app.apk PAYER=emulator-5554 PAYEE=emulator-5556 node e2e/android.ts
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {promisify} from 'node:util'
import {rpc, scValToNative} from '@stellar/stellar-sdk'
import deployment from '../src/deployment.json' with {type: 'json'}

const run = promisify(execFile)
const {APK, PAYER = 'emulator-5554', PAYEE = 'emulator-5556', SHOTS = 'e2e/shots', CHECK = 'pay'} = process.env
const APP = 'app.airclasp'
const PIN = '1234'
rmSync(SHOTS, {recursive: true, force: true})
mkdirSync(SHOTS, {recursive: true})

type Item = {text: string; label: string; enabled: boolean; kind: string; x: number; y: number}
let shot = 0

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
      if (items.some(item => item.label === 'Device locked')) {
        await this.sh('input keyevent 224; wm dismiss-keyguard')
        await wait(1000)
        await this.sh(`input text ${PIN}; input keyevent 66`)
        await wait(1000)
      }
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

  async enterPin() {
    // The lock screen for the PIN belongs to Android, not to Airclasp.
    await this.find(/^(Enter your PIN|Use PIN|Re-enter your PIN|Enter PIN).*/, 20_000).catch(() => {})
    await wait(700)
    await this.sh(`input text ${PIN}; input keyevent 66`)
  }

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
    await this.sh('wm size 720x1560; wm density 280')
    await this.sh('for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done')
    await this.sh('input keyevent 224; wm dismiss-keyguard')
    await wait(1500)
    await this.sh(`locksettings set-pin ${PIN} || true; svc power stayon true; settings put system screen_off_timeout 1800000`)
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

  async setUp() {
    await this.install()
    await this.find('Get started', 150_000)
    await this.picture(`${this.name}-welcome`)
    await this.press('Get started', /^Your name$/)
    await wait(1500)
    await this.sh(`input text ${this.name}`)
    await this.find(this.name)
    await this.sh('input keyevent 4')
    await wait(1000)
    await this.press('Create test wallet')
    await this.find('Offline reserve', 180_000)
    await this.picture(`${this.name}-home`)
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
  await payer.enterPin()
  await payer.find('Send nearby', 60_000)
  await payer.press('Back')

  await payee.press('Sync now')
  await payee.find(/^Last sync: (?!Syncing)/, 60_000)
  await Promise.all([payer.internet(false), payee.internet(false)])
  await Promise.all([payer.find(/^Offline · last sync/, 60_000), payee.find(/^Offline · last sync/, 60_000)])
  result.bothOffline = true
  await payer.picture('offline')

  await payee.press('Receive')
  await payee.type('15')
  await payee.press('Request')
  await payee.find(/^Requesting 15/)
  const payeeSuffix = (await payee.find(/^You show up as Ada/)).text.match(/•••• (\w{4})/)![1]
  await payee.picture('requesting')
  await payer.press('Send')
  await payer.type('15')
  await payer.press('Find recipient', /^Ada, /)
  await payer.find('Review payment')
  result.connectedOverBluetooth = true
  await payer.picture('review')
  await payer.press('Authorize')
  await payer.enterPin()
  await payer.press('Use a drawn hand', 'Show it, then close it')
  await payer.find(/^Ready to send to Ada/)
  await payer.picture('ready-to-send')
  await payee.press('Use a drawn hand', 'Show the fist, then open it')
  await payer.find('Sent to Ada', 40_000)
  await payee.find('Received offline', 40_000)
  await payer.picture('sent')
  await payee.picture('received')
  result.paidOffline = true

  await payee.press('Done')
  await payee.internet(true)
  await payee.find(/^Cjay, Settled/, 120_000)
  await payee.press(/^Cjay, Settled/)
  await payee.find('View transaction')
  await payee.picture('settled')
  result.settled = true
  result.tx = await paidTransaction(payeeSuffix, 150_000_000n)
  console.log('Two Android phones paid over Bluetooth, offline, and it settled on Stellar.')
}

try {
  await payer.setUp()
  if (CHECK === 'pay') await payee.setUp()

  await payer.press('Reserve', 'Add funds')
  await payer.type('50')
  await payer.press('Set aside')
  await payer.find('Ready without internet', 120_000)
  await payer.picture('reserve')
  await payer.press('Back')

  await payer.press('Send', 'Read my palm')
  if (CHECK === 'camera') {
    // The reader is real here. It has to open the camera, load its hand model and see no hand.
    await payer.find(/^Show your open palm/, 90_000)
    result.cameraReaderStarted = true
    await payer.picture('camera-reader')
  } else await pay()
} catch (error) {
  result.failed = String(error)
  await Promise.all(phones.map(phone => phone.picture(`failure-${phone.name}`).catch(() => {})))
  throw error
} finally {
  writeFileSync(`${SHOTS}/result.json`, JSON.stringify(result, null, 2) + '\n')
  for (const phone of phones) {
    const log = await phone.adb('logcat', '-d', '-v', 'time', 'ReactNativeJS:V', 'BluetoothGatt:D', 'BluetoothGattServer:D', 'BtGatt:D', 'chromium:I', '*:S').catch(String)
    console.log(`--- ${phone.name}\n${log.split('\n').slice(-60).join('\n')}`)
  }
}
assert.ok(result.settled || result.cameraReaderStarted)
