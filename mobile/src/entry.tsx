import {registerRootComponent} from 'expo'
import {StatusBar} from 'expo-status-bar'
import {useEffect, useState} from 'react'
import {Linking, View} from 'react-native'
import {SafeAreaProvider} from 'react-native-safe-area-context'
import {PhoneApp} from './app/app.tsx'
import {nativePlatform} from './app/native-platform.ts'
import {NativeScanner} from './app/native-scanner.tsx'
import {Phone} from './app/phone.ts'
import {TestScanner} from './demo/test-scanner.tsx'
import deployment from './deployment.json'
import {fonts, useFonts} from './ui/fonts.ts'
import {color} from './ui/theme.ts'

// Only the build for emulators, which have no hand to show, offers the drawn one.
const Scanner = process.env.EXPO_PUBLIC_DRAWN_HAND === '1' ? TestScanner : NativeScanner
const phone = new Phone(nativePlatform(), deployment)
const openLink = (url: string) => void Linking.openURL(url)

function App() {
  const [fontsReady, fontsFailed] = useFonts(fonts)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { void phone.load().then(() => setLoaded(true)) }, [])
  return (
    <SafeAreaProvider>
      <StatusBar style="light"/>
      {loaded && (fontsReady || fontsFailed)
        ? <PhoneApp phone={phone} Scanner={Scanner} openLink={openLink}/>
        : <View style={{flex: 1, backgroundColor: color.obsidian}}/>}
    </SafeAreaProvider>
  )
}
registerRootComponent(App)
