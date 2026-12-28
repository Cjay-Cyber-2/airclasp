import type {Hint, ScanMode} from '../core/scan.ts'
import type {Incoming, Outgoing} from '../core/wallet.ts'

export const ago = (atMs: number | null, nowMs: number): string => {
  if (atMs === null) return 'Never'
  const minutes = Math.floor((nowMs - atMs) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`
}

export const clock = (atMs: number) =>
  new Date(atMs).toLocaleString(undefined, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})

export const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short'})

export const reference = (id: string) => `AC-${id.slice(0, 4).toUpperCase()}`

export const incomingStatus: Record<Incoming['status'], string> = {
  pending: 'Pending settlement', settled: 'Settled on Stellar', overdrawn: 'Not paid', expired: 'Expired',
}

export const outgoingStatus = (payment: Outgoing): string =>
  payment.settled ? 'Settled on Stellar' : payment.delivery === 'delivered' ? 'Pending settlement' : 'Check payment'

export const hints: Record<Hint, string> = {
  'one-hand': 'Show only one hand',
  'show-palm': 'Show your open palm',
  hold: 'Hold still',
  closer: 'Bring your hand closer',
  inside: 'Keep your whole hand in view',
  'turn-over': 'Turn your palm to the camera',
  light: 'Find more even light',
  blurry: 'Hold still, the picture is blurry',
  'move-a-little': 'Good. Now move your hand a little',
  'close-hand': 'Now close your hand',
  'show-fist': 'Show your closed fist',
  'open-hand': 'Now open your hand',
}

export const scanTitles: Record<ScanMode, string> = {
  enroll: 'Open your palm', grab: 'Open your palm', release: 'Open your fist here',
}
