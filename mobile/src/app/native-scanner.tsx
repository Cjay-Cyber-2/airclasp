import {Camera} from 'expo-camera'
import {useEffect, useRef, useState} from 'react'
import {StyleSheet} from 'react-native'
import {WebView} from 'react-native-webview'
import type {ScannerProps} from '../screens/context.ts'
import {color} from '../ui/theme.ts'
import {hearScanner} from './scanner-messages.ts'

/** The palm reader page, packed inside the app. It works with no internet. */
const PAGE = 'file:///android_asset/scanner/index.html'
/** An old web view or a stuck camera says nothing at all, so silence has to become an error. */
const START_LIMIT_MS = 45_000

export function NativeScanner(props: ScannerProps) {
  const [allowed, setAllowed] = useState(false)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    void Camera.requestCameraPermissionsAsync().then(({granted}) =>
      granted ? setAllowed(true) : latest.current.onError('denied'))
  }, [])
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!allowed || started) return
    const timer = setTimeout(() => latest.current.onError('failed'), START_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [allowed, started])
  if (!allowed) return null
  return (
    <WebView
      source={{uri: `${PAGE}#mode=${props.mode}&facing=user`}} style={styles.page}
      originWhitelist={['file://*']} onShouldStartLoadWithRequest={({url}) => url.startsWith(PAGE)}
      allowFileAccess allowFileAccessFromFileURLs allowUniversalAccessFromFileURLs
      mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
      onMessage={({nativeEvent}) => {
        setStarted(true)
        hearScanner(nativeEvent.data, latest.current)
      }}
      onError={() => latest.current.onError('failed')} onRenderProcessGone={() => latest.current.onError('failed')}
    />
  )
}

const styles = StyleSheet.create({page: {flex: 1, backgroundColor: color.obsidian}})
