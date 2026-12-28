const {withAppBuildGradle} = require('expo/config-plugins')

// Packs mobile/public (the palm reader page and its hand model) inside the Android app.
const PACK = `
android {
    sourceSets { main { assets.srcDirs += ["$projectDir/../../public"] } }
}
`
module.exports = config => withAppBuildGradle(config, gradle => {
  if (!gradle.modResults.contents.includes('/../../public')) gradle.modResults.contents += PACK
  return gradle
})
