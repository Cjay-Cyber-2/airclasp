const {getDefaultConfig} = require('expo/metro-config')
const {join} = require('node:path')

const config = getDefaultConfig(__dirname)
// Colours, sizes, wallet logos and the hand come straight from the shared folders.
config.watchFolders = [join(__dirname, '../design'), join(__dirname, '../assets/wallets'), join(__dirname, '../assets/hand')]
config.resolver.nodeModulesPaths = [join(__dirname, 'node_modules')]
// WalletConnect keeps its session in the app's own database instead of a second storage library.
const resolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, name, platform) => {
  const wanted = name === '@react-native-async-storage/async-storage' ? 'expo-sqlite/kv-store' : name
  return (resolve ?? context.resolveRequest)(context, wanted, platform)
}
module.exports = config
