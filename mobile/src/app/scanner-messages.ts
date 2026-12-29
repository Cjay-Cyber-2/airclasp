import type {ScannerProps} from '../screens/context.ts'

type Message =
  | {type: 'loaded'}
  | {type: 'ready'}
  | {type: 'hint'; hint: Parameters<ScannerProps['onHint']>[0]; captured: number}
  | {type: 'light'}
  | {type: 'done'; palms: Parameters<ScannerProps['onPalms']>[0]}
  | {type: 'error'; reason: Parameters<ScannerProps['onError']>[0]}

/** Passes one message from the scanner page (scanner/main.ts) to the screen that opened it. */
export function hearScanner(text: string, {onHint, onLight, onPalms, onError}: ScannerProps) {
  const message = JSON.parse(text) as Message
  if (message.type === 'hint') onHint(message.hint, message.captured)
  if (message.type === 'light') onLight()
  if (message.type === 'done') onPalms(message.palms, false)
  if (message.type === 'error') onError(message.reason)
}
