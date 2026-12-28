const {getDefaultConfig} = require('expo/metro-config')
const {join} = require('node:path')

const config = getDefaultConfig(__dirname)
// Colours and sizes come straight from the design folder.
config.watchFolders = [join(__dirname, '../design')]
module.exports = config
