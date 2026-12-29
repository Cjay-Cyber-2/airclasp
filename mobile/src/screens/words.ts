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

export const short = (account: string) => `${account.slice(0, 4)}…${account.slice(-4)}`

/** "Today", "Yesterday" or a date, for grouping the activity list. */
export const dayName = (atMs: number, nowMs: number): string => {
  const start = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const days = Math.round((start(nowMs) - start(atMs)) / 86_400_000)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(atMs).toLocaleDateString(undefined, {day: 'numeric', month: 'long'})
}
export const time = (atMs: number) => new Date(atMs).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'})

export const incomingStatus: Record<Incoming['status'], string> = {
  pending: 'Waiting for internet', settled: 'Settled on Stellar', overdrawn: 'Not paid', expired: 'Expired',
}

/** The person who was paid settles it. Until then the payer's phone can only say it was handed over. */
export const outgoingStatus = (payment: Outgoing): string =>
  payment.settled ? 'Settled on Stellar' : payment.delivery === 'delivered' ? 'Handed over' : 'Not confirmed'

export const walletName = {airclasp: 'Airclasp wallet', freighter: 'Varial (Freighter)', other: 'Your own wallet'} as const

export const hints: Record<Hint, string> = {
  'show-palm': 'Show your open palm',
  hold: 'Hold still',
  closer: 'Bring your hand closer',
  inside: 'Fit your whole hand in the picture',
  'turn-over': 'Turn your palm to the camera',
  dark: 'Too dark. Find a little more light',
  bright: 'Too bright. Tilt away from the light',
  blurry: 'Hold still, the picture is blurry',
  'move-a-little': 'Good. Now move your hand a little',
  'close-hand': 'Now close your hand',
  'show-fist': 'Show your closed fist',
  'open-hand': 'Now open your hand',
}

export const scanTitles: Record<ScanMode, string> = {
  enroll: 'Learning your palm', grab: 'Pick up the money', release: 'Drop the money here',
}
