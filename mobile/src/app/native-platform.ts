import {requireNativeModule} from 'expo'
import {getRandomBytes, getRandomValues} from 'expo-crypto'
import * as Network from 'expo-network'
import * as SecureStore from 'expo-secure-store'
import {Storage} from 'expo-sqlite/kv-store'
import {AppState, Linking, PermissionsAndroid, Platform as Device, type Permission} from 'react-native'
import {Buffer} from 'buffer'
import walletconnect from '../walletconnect.json'
import {BluetoothRadio, type RadioModule} from './bluetooth-radio.ts'
import {explainSilence, freighterPhone, startWalletConnect} from './freighter-phone.ts'
import {screenHolds} from './screen-holds.ts'
import type {Platform, SecretName, SecretStore} from './platform.ts'

/** Secure storage keeps small entries, so a palm template is saved in pieces. The count goes last. */
const PIECE = 1800
const options = {keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}
const secrets: SecretStore = {
  async remove(name: SecretName) {
    const count = Number(await SecureStore.getItemAsync(name, options) ?? 0)
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${name}.${i}`, options)
    await SecureStore.deleteItemAsync(name, options)
  },
  async get(name: SecretName) {
    const count = Number(await SecureStore.getItemAsync(name, options) ?? 0)
    if (!count) return null
    const pieces = await Promise.all(Array.from({length: count}, (_, i) => SecureStore.getItemAsync(`${name}.${i}`, options)))
    return pieces.includes(null) ? null : pieces.join('')
  },
  async set(name: SecretName, value: string) {
    const pieces = value.match(new RegExp(`.{1,${PIECE}}`, 'gs'))!
    for (const [i, piece] of pieces.entries()) await SecureStore.setItemAsync(`${name}.${i}`, piece, options)
    await SecureStore.setItemAsync(name, String(pieces.length), options)
  },
}

async function askForBluetooth(): Promise<boolean> {
  const {BLUETOOTH_SCAN, BLUETOOTH_ADVERTISE, BLUETOOTH_CONNECT, ACCESS_FINE_LOCATION} = PermissionsAndroid.PERMISSIONS
  const wanted: Permission[] = Number(Device.Version) >= 31
    ? [BLUETOOTH_SCAN, BLUETOOTH_ADVERTISE, BLUETOOTH_CONNECT] : [ACCESS_FINE_LOCATION]
  const answers = await PermissionsAndroid.requestMultiple(wanted)
  return wanted.every(permission => answers[permission] === PermissionsAndroid.RESULTS.GRANTED)
}

// WalletConnect expects these to exist, as they do in a browser.
const world = globalThis as {crypto?: object; Buffer?: typeof Buffer}
world.crypto ??= {getRandomValues}
world.Buffer ??= Buffer

const moduleRadio = requireNativeModule<RadioModule>('AirclaspRadio')

const LOOK_AGAIN_MS = 4_000

export function nativePlatform(): Platform {
  // Assume a connection until told otherwise. A wrong guess only means a failed sync.
  let online = true
  const listeners = new Set<() => void>()
  const hear = (state: Network.NetworkState) => {
    // `isInternetReachable` waits for Android's own check, which can lag far behind a working connection.
    const next = state.isConnected !== false
    if (next === online) return
    online = next
    listeners.forEach(handler => handler())
  }
  Network.addNetworkStateListener(hear)
  const look = () => void Network.getNetworkStateAsync().then(hear, () => {})
  look()
  // Android can miss a change while the app is in the background, or between Wi-Fi and mobile data.
  AppState.addEventListener('change', state => { if (state === 'active') look() })
  setInterval(look, LOOK_AGAIN_MS)
  return {
    store: {get: key => Storage.getItemSync(key), set: (key, value) => Storage.setItemSync(key, value)},
    secrets,
    radio: new BluetoothRadio(moduleRadio, askForBluetooth),
    screen: screenHolds((awake, bright) => void moduleRadio.screen(awake, bright).catch(() => {})),
    random: getRandomBytes,
    online: () => online,
    onOnline: handler => {
      listeners.add(handler)
      return () => void listeners.delete(handler)
    },
    freighter: walletconnect.projectId
      ? freighterPhone({start: () => startWalletConnect(walletconnect.projectId), open: url => Linking.openURL(url), explain: () => explainSilence(),
        onReturn: tell => {
          const watch = AppState.addEventListener('change', state => { if (state === 'active') tell() })
          return () => watch.remove()
        },
        comeBack: () => { if (AppState.currentState !== 'active') void Linking.openURL('airclasp://').catch(() => {}) },
      })
      : {unavailable: 'Connecting Freighter on a phone is not ready in this build. Use the Airclasp wallet for now'},
  }
}
