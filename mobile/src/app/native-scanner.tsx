import {requireNativeModule} from 'expo'
import {Camera} from 'expo-camera'
import {useEffect, useRef, useState} from 'react'
import {Platform, StyleSheet, View} from 'react-native'
import {WebView} from 'react-native-webview'
import type {ScannerProps} from '../screens/context.ts'
import {Spinner} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import {hearScanner} from './scanner-messages.ts'

/** The palm reader page, packed inside the app. It works with no internet. */
const PAGE = Platform.OS === 'ios'
  ? requireNativeModule<{scannerPage: string}>('AirclaspRadio').scannerPage
  : 'file:///android_asset/scanner/index.html'
/** An old web view or a stuck camera says nothing at all, so silence has to become an error. */
const START_LIMIT_MS = 45_000

export function NativeScanner(props: ScannerProps) {
  const [allowed, setAllowed] = useState(false)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    if (!PAGE) { latest.current.onError('failed'); return }
    void Camera.requestCameraPermissionsAsync().then(({granted}) =>
      granted ? setAllowed(true) : latest.current.onError('denied'), () => latest.current.onError('failed'))
  }, [])
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!allowed || started) return
    const timer = setTimeout(() => latest.current.onError('failed'), START_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [allowed, started])
  const loader = <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.cover]}><Spinner/></View>
  if (!allowed) return loader
  return (
    <View style={styles.page}><WebView
      source={{uri: `${PAGE}#mode=${props.mode}&facing=user`}} style={styles.page}
      originWhitelist={['file://*']} onShouldStartLoadWithRequest={({url}) => url.split('#')[0] === PAGE}
      allowFileAccess allowFileAccessFromFileURLs allowsInlineMediaPlayback
      allowingReadAccessToURL={PAGE.slice(0, PAGE.lastIndexOf('/') + 1)}
      onContentProcessDidTerminate={() => latest.current.onError('failed')}
      mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
      onMessage={({nativeEvent}) => {
        setStarted(true)
        hearScanner(nativeEvent.data, latest.current)
      }}
      onError={() => latest.current.onError('failed')} onRenderProcessGone={() => latest.current.onError('failed')}
    />{!started && loader}</View>
  )
}

const styles = StyleSheet.create({cover: {justifyContent: 'center', alignItems: 'center', backgroundColor: color.obsidian}, page: {flex: 1, backgroundColor: color.obsidian}})
