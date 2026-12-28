import {registerRootComponent} from 'expo'
import {StatusBar} from 'expo-status-bar'
import {useEffect, useState} from 'react'
import {Linking} from 'react-native'
import {SafeAreaProvider} from 'react-native-safe-area-context'
import {PhoneApp} from './app/app.tsx'
import {nativePlatform} from './app/native-platform.ts'
import {NativeScanner} from './app/native-scanner.tsx'
import {Phone} from './app/phone.ts'
import {TestScanner} from './demo/test-scanner.tsx'
import deployment from './deployment.json'
import {fonts, useFonts} from './ui/fonts.ts'
import {Opening} from './ui/parts.tsx'

// Only the build for emulators, which have no hand to show, offers the drawn one.
const Scanner = process.env.EXPO_PUBLIC_DRAWN_HAND === '1' ? TestScanner : NativeScanner
const phone = new Phone(nativePlatform(), deployment)
const openLink = (url: string) => void Linking.openURL(url)

function App() {
  const [fontsReady, fontsFailed] = useFonts(fonts)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const open = () => {
    setFailed(false)
    void phone.load().then(() => setLoaded(true), () => setFailed(true))
  }
  useEffect(open, [])
  useEffect(() => {
    // Optional on launch. Send and Receive will ask again if the radio is off.
    void phone.platform.radio.prepare().catch(() => {})
  }, [])
  return (
    <SafeAreaProvider>
      <StatusBar style="light"/>
      {loaded && (fontsReady || fontsFailed)
        ? <PhoneApp phone={phone} Scanner={Scanner} openLink={openLink}/>
        : <Opening retry={failed ? open : undefined}/>}
    </SafeAreaProvider>
  )
}
registerRootComponent(App)
