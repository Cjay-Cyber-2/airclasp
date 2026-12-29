import {Camera} from 'expo-camera'
import {useEffect, useRef, useState} from 'react'
import {AppState, StyleSheet, View} from 'react-native'
import {WebView} from 'react-native-webview'
import type {ScannerProps} from '../screens/context.ts'
import {Spinner} from '../ui/motion.tsx'
import {color} from '../ui/theme.ts'
import {hearScanner} from './scanner-messages.ts'

/** The palm reader page, packed inside the app. It works with no internet. */
const PAGE = 'file:///android_asset/scanner/index.html'
/** An old web view or a stuck camera says nothing at all, so silence has to become an error. */
const START_LIMIT_MS = 45_000
const LOADED = JSON.stringify({type: 'loaded'})

export function NativeScanner(props: ScannerProps) {
  const [allowed, setAllowed] = useState(false)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    void Camera.requestCameraPermissionsAsync().then(({granted}) =>
      granted ? setAllowed(true) : latest.current.onError('denied'), () => latest.current.onError('failed'))
  }, [])
  const page = useRef<WebView<object>>(null)
  const [loaded, setLoaded] = useState(false)
  const [started, setStarted] = useState(false)
  const {live} = props
  /** Goes up when the person comes back to the app, because Android takes the camera away meanwhile. */
  const [visit, setVisit] = useState(0)
  useEffect(() => {
    if (!live || !started) return
    let away = false
    const watch = AppState.addEventListener('change', state => {
      if (state === 'background') away = true
      if (state !== 'active' || !away) return
      setLoaded(false)
      setStarted(false)
      setVisit(count => count + 1)
    })
    return () => watch.remove()
  }, [live, started])
  useEffect(() => { if (!live) setStarted(false) }, [live])
  useEffect(() => { if (live && loaded) page.current?.injectJavaScript('begin(); true') }, [live, loaded])
  useEffect(() => {
    if (!allowed || !live || started) return
    const timer = setTimeout(() => latest.current.onError('failed'), START_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [allowed, live, started])
  const loader = <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.cover]}><Spinner/></View>
  if (!allowed) return loader
  return (
    <View style={styles.page}><WebView key={visit} ref={page}
      source={{uri: `${PAGE}#mode=${props.mode}&facing=${props.facing}&early`}} style={styles.page}
      originWhitelist={['file://*']} onShouldStartLoadWithRequest={({url}) => url.split('#')[0] === PAGE}
      allowFileAccess allowFileAccessFromFileURLs
      mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
      onMessage={({nativeEvent}) => {
        if (nativeEvent.data === LOADED) return setLoaded(true)
        setStarted(true)
        hearScanner(nativeEvent.data, latest.current)
      }}
      onError={() => latest.current.onError('failed')} onRenderProcessGone={() => latest.current.onError('failed')}
    />{!started && loader}</View>
  )
}

const styles = StyleSheet.create({cover: {justifyContent: 'center', alignItems: 'center', backgroundColor: color.obsidian}, page: {flex: 1, backgroundColor: color.obsidian}})
