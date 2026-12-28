import {requireNativeModule} from 'expo'
import {getRandomBytes} from 'expo-crypto'
import * as Lock from 'expo-local-authentication'
import * as Network from 'expo-network'
import * as SecureStore from 'expo-secure-store'
import {Storage} from 'expo-sqlite/kv-store'
import {Alert, Linking, PermissionsAndroid, Platform as Device, type Permission} from 'react-native'
import {BluetoothRadio, type RadioModule} from './bluetooth-radio.ts'
import type {Platform, SecretName, SecretStore} from './platform.ts'

/** Secure storage keeps small entries, so a palm template is saved in pieces. The count goes last. */
const PIECE = 1800
const options = {keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}
const secrets: SecretStore = {
  async removePalm() {
    const count = Number(await SecureStore.getItemAsync('palm', options) ?? 0)
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`palm.${i}`, options)
    await SecureStore.deleteItemAsync('palm', options)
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
  if (Device.OS === 'ios') return true
  const {BLUETOOTH_SCAN, BLUETOOTH_ADVERTISE, BLUETOOTH_CONNECT, ACCESS_FINE_LOCATION} = PermissionsAndroid.PERMISSIONS
  const wanted: Permission[] = Number(Device.Version) >= 31
    ? [BLUETOOTH_SCAN, BLUETOOTH_ADVERTISE, BLUETOOTH_CONNECT] : [ACCESS_FINE_LOCATION]
  const answers = await PermissionsAndroid.requestMultiple(wanted)
  return wanted.every(permission => answers[permission] === PermissionsAndroid.RESULTS.GRANTED)
}

const moduleRadio = requireNativeModule<RadioModule>('AirclaspRadio')
let lastPrompt = 0
async function power() {
  const enabled = moduleRadio.power ? await moduleRadio.power() : moduleRadio.isOn!()
  if (!enabled && Date.now() - lastPrompt > 5000) {
    lastPrompt = Date.now()
    Alert.alert('Turn on Bluetooth', 'Use Bluetooth for nearby payments. Your wallet and history work without it.', [
      {text: 'Later', style: 'cancel'},
      {text: 'Settings', onPress: () => {
        const task = Device.OS === 'android' ? Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS') : Linking.openSettings()
        void task.catch(() => {})
      }},
    ])
  }
  return enabled
}

async function unlock(reason: string): Promise<boolean> {
  const emulator = process.env.EXPO_PUBLIC_DRAWN_HAND === '1'
  const level = await Lock.getEnrolledLevelAsync()
  if (level === Lock.SecurityLevel.NONE || (!emulator && level < Lock.SecurityLevel.BIOMETRIC_STRONG)) {
    throw new Error('Set up Face ID or a strong fingerprint or face unlock on this phone first.')
  }
  return (await Lock.authenticateAsync({
    promptMessage: reason, cancelLabel: 'Not now', disableDeviceFallback: !emulator,
    biometricsSecurityLevel: emulator ? 'weak' : 'strong',
  })).success
}

export function nativePlatform(): Platform {
  // Assume a connection until told otherwise. A wrong guess only means a failed sync.
  let online = true
  const listeners = new Set<() => void>()
  const hear = (state: Network.NetworkState) => {
    const next = state.isConnected !== false && state.isInternetReachable !== false
    if (next === online) return
    online = next
    listeners.forEach(handler => handler())
  }
  Network.addNetworkStateListener(hear)
  void Network.getNetworkStateAsync().then(hear)
  return {
    store: {get: key => Storage.getItemSync(key), set: (key, value) => Storage.setItemSync(key, value)},
    secrets,
    radio: new BluetoothRadio(moduleRadio, askForBluetooth, power),
    random: getRandomBytes,
    online: () => online,
    onOnline: handler => {
      listeners.add(handler)
      return () => void listeners.delete(handler)
    },
    unlock,
  }
}
