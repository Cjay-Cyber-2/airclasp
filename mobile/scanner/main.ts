// The live palm reader. It runs as its own page so the browser edition and the phone app
// (inside a web view) use the same code. Video stays on this page: only palm codes leave it.
import {FilesetResolver, HandLandmarker} from '@mediapipe/tasks-vision'
import type {Hand, Point} from '../src/core/palm.ts'
import {ScanMachine, type ScanMode, type ScanStep} from '../src/core/scan.ts'
import {drawOutline} from './outline.ts'

type NativeWindow = Window & {ReactNativeWebView?: {postMessage(text: string): void}}
const options = new URLSearchParams(location.hash.slice(1))
const mode = options.get('mode') as ScanMode
const facing = options.get('facing') === 'environment' ? 'environment' : 'user'
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

const video = document.querySelector('video')!
const outline = document.querySelector('canvas')!
const work = document.createElement('canvas')
const workContext = work.getContext('2d', {willReadFrequently: true})!

const began = performance.now()
function note(text: string) { document.title += ` | ${Math.round((performance.now() - began) / 1000)}s ${text}` }
addEventListener('error', event => note(`error ${event.message}`))
addEventListener('unhandledrejection', event => note(`rejected ${event.reason}`))
for (const level of ['error', 'warn', 'log'] as const) { const old = console[level]; console[level] = (...all: unknown[]) => { note(`${level} ${all.join(' ').slice(0, 90)}`); old(...all) } }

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
  note('files loaded')
  const url = (data: ArrayBuffer, type: string) => URL.createObjectURL(new Blob([data], {type}))
  return HandLandmarker.createFromOptions({
    wasmLoaderPath: url(script, 'text/javascript'), wasmBinaryPath: url(binary, 'application/wasm'),
  } as Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, {
    baseOptions: {modelAssetBuffer: new Uint8Array(model), delegate: 'CPU'},
    runningMode: 'VIDEO', numHands: 1,
    minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.6,
  })
}

async function openCamera() {
  if (!navigator.mediaDevices) throw new DOMException('No camera here', 'NotFoundError')
  note('devices ' + (await navigator.mediaDevices.enumerateDevices()).map(d => d.kind + ':' + d.label).join(','))
  navigator.mediaDevices.getUserMedia({video: true}).then(() => note('plain ok'), e => note(`plain ${e}`))
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: {facingMode: facing, width: {ideal: 1280}, height: {ideal: 960}},
  })
  note('camera granted')
  addEventListener('pagehide', () => stream.getTracks().forEach(track => track.stop()))
  video.srcObject = stream
  const actual = stream.getVideoTracks()[0].getSettings().facingMode
  const mirrored = (actual ?? facing) !== 'environment'
  video.classList.toggle('mirror', mirrored)
  outline.classList.toggle('mirror', mirrored)
  note('playing')
  await video.play()
  note('played')
}

function pixels() {
  const {videoWidth: width, videoHeight: height} = video
  if (work.width !== width || work.height !== height) Object.assign(work, {width, height})
  workContext.drawImage(video, 0, 0)
  const {data} = workContext.getImageData(0, 0, width, height)
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8
  return {data: gray, width, height}
}

async function run() {
  await Promise.all([openCamera(), openModel().then(m => { note('model ready'); return m })]).then(([, landmarker]) => {
    tell({type: 'ready'})
    const machine = new ScanMachine(mode)
    let last = ''
    let seenSince = 0
    const tick = (atMs: number) => {
      if (video.readyState >= 2) {
        const {videoWidth: width, videoHeight: height} = video
        const found = landmarker.detectForVideo(video, atMs)
        const points: Point[] | undefined = found.landmarks[0]?.map(p => ({x: p.x * width, y: p.y * height}))
        // The model names hands as if the picture were mirrored. Ours is not, so swap.
        const side: Hand = found.handedness[0]?.[0].categoryName === 'Left' ? 'right' : 'left'
        seenSince = points ? seenSince || atMs : 0
        drawOutline(outline, points ?? null, width, height, still ? 1 : (atMs - seenSince) / 600)
        const step = machine.next({atMs, width, height, pixels, hand: points ? {side, points} : null})
        report(step)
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
      landmarker.close()
    }
    requestAnimationFrame(tick)
  })
}

run().catch((error: unknown) => {
  note(`failed ${error}`)
  const name = error instanceof DOMException ? error.name : ''
  const reason = name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing'
    : name === 'NotReadableError' ? 'busy' : 'failed'
  tell({type: 'error', reason, detail: String(error)})
})
