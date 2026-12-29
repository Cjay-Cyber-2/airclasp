import {NavigationBar} from 'expo-navigation-bar'
import {StatusBar} from 'expo-status-bar'

/** Android's clock and buttons, in the colour that can be read on this screen. The last one shown wins. */
export function PhoneBars({icons}: {icons: 'light' | 'dark'}) {
  return <><StatusBar style={icons}/><NavigationBar style={icons}/></>
}
