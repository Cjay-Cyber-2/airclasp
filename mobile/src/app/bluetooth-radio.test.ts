import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BluetoothRadio, type RadioModule} from './bluetooth-radio.ts'
import type {Link} from '../core/protocol.ts'

/** Two radio modules joined together. Packets keep their order, like Bluetooth. */
function pair(packetSize = 20, answers = true) {
  const handlers = [new Map<string, Set<Function>>(), new Map<string, Set<Function>>()]
  const emit = (side: number, event: string, value: unknown) => handlers[side].get(event)?.forEach(run => run(value))
  const sent: string[] = []
  const modules = [0, 1].map(side => ({
    screen: async () => {}, power: async () => true,
    listen: async (name: string, suffix: string) => emit(1 - side, 'onPeer', {id: 'phone', name, suffix}),
    stopListening: async () => {}, find: async () => {}, stopFinding: async () => {},
    connect: async () => {
      setTimeout(() => { if (answers) [0, 1].forEach(end => emit(end, 'onOpen', {link: 'a', packetSize})) })
      return 'a'
    },
    send: async (link: string, hex: string) => { sent.push(hex); emit(1 - side, 'onPacket', {link, hex}) },
    close: async (link: string) => [0, 1].forEach(end => emit(end, 'onClose', {link})),
    addListener: (event: string, handler: Function) => {
      if (!handlers[side].has(event)) handlers[side].set(event, new Set())
      handlers[side].get(event)!.add(handler)
      return {remove: () => handlers[side].get(event)!.delete(handler)}
    },
  } as RadioModule))
  return {radios: modules.map(module => new BluetoothRadio(module, async () => true)), emit, sent}
}

test('finds a phone, splits messages into packets and rebuilds them', async () => {
  const {radios: [payer, payee], sent} = pair()
  let found: {name: string; suffix: string}[] = []
  const stop = payer.find(peers => { found = peers }, assert.fail)
  let hosted: Link | null = null
  const hide = payee.listen({name: 'Ada', suffix: '8F2K'}, link => { hosted = link }, assert.fail)
  assert.deepEqual(found, [{id: 'phone', name: 'Ada', suffix: '8F2K'}])
  const link = await payer.connect('phone')
  const message = Uint8Array.from({length: 300}, (_, i) => i % 256)
  link.send(message)
  const got: Uint8Array[] = []
  hosted!.onMessage(bytes => got.push(bytes))
  link.send(message)
  assert.deepEqual(got, [message, message])
  assert.ok(sent.every(hex => hex.length <= 40))
  let closed = 0
  link.onClose(() => closed++)
  hosted!.onClose(() => closed++)
  hosted!.close()
  await Promise.resolve()
  assert.equal(closed, 2)
  stop()
  hide()
})

test('a failed connection is an error, not a silent wait', async () => {
  const {radios: [payer], emit} = pair(20, false)
  const attempt = payer.connect('phone')
  setTimeout(() => emit(0, 'onClose', {link: 'a'}))
  await assert.rejects(attempt, /Could not connect/)
})

test('says so when the person leaves Bluetooth off', async () => {
  const radio = new BluetoothRadio({addListener: () => ({remove() {}}), power: async () => false} as unknown as RadioModule,
    async () => true)
  await assert.rejects(radio.prepare(), /needs Bluetooth/)
})
