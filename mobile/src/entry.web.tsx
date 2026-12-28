import {registerRootComponent} from 'expo'
import {fonts, useFonts} from './ui/fonts.ts'
import {Demo} from './demo/demo.tsx'

function Web() {
  const [ready, failed] = useFonts(fonts)
  return ready || failed ? <Demo/> : null
}
registerRootComponent(Web)
