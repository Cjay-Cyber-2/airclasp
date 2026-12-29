// The live palm reader. It runs as its own page so the browser edition and the phone app
// (inside a web view) use the same code. Video stays on this page: only palm codes leave it.
import {FilesetResolver, HandLandmarker} from '@mediapipe/tasks-vision'
import {LightMeter} from '../src/core/light.ts'
import type {Hand, Point} from '../src/core/palm.ts'
import {ScanMachine, type ScanMode, type ScanStep} from '../src/core/scan.ts'

type NativeWindow = Window & {ReactNativeWebView?: {postMessage(text: string): void}}
const options = new URLSearchParams(location.hash.slice(1))
const mode = options.get('mode') as ScanMode
const facing = options.get('facing') === 'environment' ? 'environment' : 'user'
/** The phone app opens this page early, so the reader is loaded before the camera is needed. */
const early = options.has('early')

const video = document.querySelector('video')!
const work = document.createElement('canvas')
const workContext = work.getContext('2d', {willReadFrequently: true})!

function tell(message: unknown) {
  const text = JSON.stringify(message)
  const native = (window as NativeWindow).ReactNativeWebView
  if (native) native.postMessage(text)
  else parent.postMessage(text, location.origin)
}

/** XHR, because `fetch` cannot read the files packed inside an Android app. */
function load(path: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('GET', path)
    request.responseType = 'arraybuffer'
    request.onload = () => request.response?.byteLength ? resolve(request.response) : reject(new Error(`Missing ${path}`))
    request.onerror = () => reject(new Error(`Missing ${path}`))
    request.send()
  })
}

async function openModel(): Promise<HandLandmarker> {
  const [script, binary, model] = await Promise.all(
    ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'hand_landmarker.task'].map(load))
  const url = (data: ArrayBuffer, type: string) => URL.createObjectURL(new Blob([data], {type}))
  return HandLandmarker.createFromOptions({
    wasmLoaderPath: url(script, 'text/javascript'), wasmBinaryPath: url(binary, 'application/wasm'),
  } as Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, {
    baseOptions: {modelAssetBuffer: new Uint8Array(model), delegate: 'CPU'},
    runningMode: 'VIDEO', numHands: 1,
    // Low, so a fist or a hand in poor light is still found. The palm match decides, not the model.
    minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
  })
}

async function openCamera() {
  if (!navigator.mediaDevices) throw new DOMException('No camera here', 'NotFoundError')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: {facingMode: facing, width: {ideal: 1280}, height: {ideal: 960}},
  })
  addEventListener('pagehide', () => stream.getTracks().forEach(track => track.stop()))
  // Another app can take the camera in the middle of a scan. Stopping it ourselves does not count.
  stream.getVideoTracks()[0].addEventListener('ended', () => tell({type: 'error', reason: 'busy'}))
  video.srcObject = stream
  const actual = stream.getVideoTracks()[0].getSettings().facingMode
  const mirrored = (actual ?? facing) !== 'environment'
  video.classList.toggle('mirror', mirrored)
  await video.play()
}

type CameraLight = {torch?: boolean; exposureCompensation?: number}
type Able = {torch?: boolean; exposureCompensation?: {min: number; max: number}}
/** Applies the light meter's wishes. A camera that cannot do one of them simply carries on without it. */
function lighting() {
  const track = (video.srcObject as MediaStream).getVideoTracks()[0]
  const able: Able = (track.getCapabilities?.() as Able | undefined) ?? {}
  const range = able.exposureCompensation
  const now: CameraLight = {}
  let lit = false
  let exposed = 0
  return (lamp: boolean, exposure: number) => {
    const before = JSON.stringify(now)
    if (lamp && !lit) {
      lit = true
      // The back camera has its own light. Beside the screen, the screen is the light.
      if (able.torch) now.torch = true
      else tell({type: 'light'})
    }
    if (exposure !== exposed && range && range.max > range.min) {
      exposed = exposure
      now.exposureCompensation = Math.max(range.min, Math.min(range.max, exposure))
    }
    if (JSON.stringify(now) !== before) track.applyConstraints({advanced: [now as MediaTrackConstraintSet]}).catch(() => {})
  }
}

const LIGHT_EVERY_MS = 150
const tiny = document.createElement('canvas')
const tinyContext = tiny.getContext('2d', {willReadFrequently: true})!
/** A picture small enough to measure many times a second without slowing the reader. */
function smallFrame() {
  const width = 48
  const height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
  if (tiny.width !== width || tiny.height !== height) Object.assign(tiny, {width, height})
  tinyContext.drawImage(video, 0, 0, width, height)
  return {data: grey(tinyContext.getImageData(0, 0, width, height).data), width, height}
}

function grey(data: Uint8ClampedArray) {
  const gray = new Uint8Array(data.length / 4)
  for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8
  return gray
}

function pixels() {
  const {videoWidth: width, videoHeight: height} = video
  if (work.width !== width || work.height !== height) Object.assign(work, {width, height})
  workContext.drawImage(video, 0, 0)
  const {data} = workContext.getImageData(0, 0, width, height)
  return {data: grey(data), width, height}
}

const model = openModel()
model.catch(() => {})
/** One gesture, from camera on to camera off. */
async function read() {
  await Promise.all([openCamera(), model]).then(([, landmarker]) => {
    tell({type: 'ready'})
    const machine = new ScanMachine(mode)
    let last = ''
    const meter = new LightMeter()
    const light = lighting()
    let measured = -Infinity
    const tick = (atMs: number) => {
      if (video.readyState >= 2) {
        const {videoWidth: width, videoHeight: height} = video
        const found = landmarker.detectForVideo(video, atMs)
        const points: Point[] | undefined = found.landmarks[0]?.map(p => ({x: p.x * width, y: p.y * height}))
        // The model names hands as if the picture were mirrored. Ours is not, so swap.
        const side: Hand = found.handedness[0]?.[0].categoryName === 'Left' ? 'right' : 'left'
        const step = machine.next({atMs, width, height, pixels, hand: points ? {side, points} : null})
        report(step)
        if (atMs - measured >= LIGHT_EVERY_MS) {
          measured = atMs
          const small = smallFrame()
          const scale = small.width / width
          const {lamp, exposure} = meter.next(atMs, small, points?.map(p => ({x: p.x * scale, y: p.y * scale})) ?? null)
          light(lamp, exposure)
        }
        if (step.palms) return finish(step)
      }
      requestAnimationFrame(tick)
    }
    const report = ({hint, captured}: ScanStep) => {
      const now = `${hint}/${captured}`
      if (now !== last) tell({type: 'hint', hint, captured})
      last = now
    }
    const finish = ({palms}: ScanStep) => {
      tell({type: 'done', palms})
      ;(video.srcObject as MediaStream).getTracks().forEach(track => track.stop())
    }
    requestAnimationFrame(tick)
  })
}

const begin = () => read().catch((error: unknown) => {
  const name = error instanceof DOMException ? error.name : ''
  const reason = name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing'
    : name === 'NotReadableError' ? 'busy' : 'failed'
  tell({type: 'error', reason, detail: String(error)})
})

// Each call reads one more gesture, so a second try does not load everything again.
if (early) Object.assign(window, {begin})
else void begin()
tell({type: 'loaded'})
