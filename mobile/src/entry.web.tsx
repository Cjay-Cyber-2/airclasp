import {Funding} from './screens/funding.web.tsx'
import {registerRootComponent} from 'expo'
import {fonts, useFonts} from './ui/fonts.ts'
import {Opening} from './ui/parts.tsx'
import {Demo} from './demo/demo.tsx'

function Web() {
  const [ready, failed] = useFonts(fonts)
  return ready || failed ? (location.hash === '#fund' ? <Funding/> : <Demo/>) : <Opening/>
}
registerRootComponent(Web)
