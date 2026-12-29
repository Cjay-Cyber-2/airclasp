import {createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentType} from 'react'
import type {Hint, ScanMode} from '../core/scan.ts'
import type {PalmCode} from '../core/palm.ts'
import type {WalletState} from '../core/wallet.ts'
import type {Phone} from '../app/phone.ts'

export type ScannerProps = {
  mode: ScanMode
  /** `user` is the camera beside the screen. The one on the back usually has a light. */
  facing: 'user' | 'environment'
  /** False while the reader only gets itself ready, with the camera off. */
  live: boolean
  onHint: (hint: Hint, captured: number) => void
  /** The room is too dark for the camera, so the screen should light the hand. Said once per scan. */
  onLight: () => void
  onPalms: (palms: PalmCode[], simulated: boolean) => void
  onError: (reason: 'denied' | 'missing' | 'busy' | 'failed') => void
}

export type Tab = 'home' | 'activity' | 'wallet' | 'settings'
export type Route =
  | {name: Tab} | {name: 'reserve' | 'fund' | 'topup' | 'send-online' | 'connect' | 'pin' | 'how'}
  | {name: 'enroll'; then?: 'send'}
  | {name: 'send' | 'receive'} | {name: 'receipt'; direction: 'in' | 'out'; id: string}

export type AppContext = {
  phone: Phone
  Scanner: ComponentType<ScannerProps>
  /** Opens a page on top. A tab starts again from there. */
  go(route: Route): void
  back(): void
  openLink(url: string): void
}
export type SyncState = {busy: boolean; error: string | null; now(): void}

const Context = createContext<AppContext | null>(null)
export const AppProvider = Context.Provider
export const useApp = () => useContext(Context)!

const Sync = createContext<SyncState>({busy: false, error: null, now: () => {}})
export const SyncProvider = Sync.Provider
export const useSync = () => useContext(Sync)

export function useWallet(): WalletState {
  const {wallet} = useApp().phone
  return useSyncExternalStore(wallet.subscribe, () => wallet.state)
}

export function useOnline(): boolean {
  const {platform} = useApp().phone
  return useSyncExternalStore(change => platform.onOnline(change), () => platform.online())
}

/** Keeps the screen from going to sleep while this shows, and at full brightness if asked. */
export function useScreen(awake: boolean, bright = false) {
  const {screen} = useApp().phone.platform
  useEffect(() => awake || bright ? screen?.hold(bright) : undefined, [screen, awake, bright])
}

/** Runs one async action at a time and keeps its error as plain text. */
export function useTask() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (reason) {
      setError(plain(reason))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return {busy, error, run, setError}
}

export const plain = (reason: unknown): string => {
  const text = reason instanceof Error ? reason.message : ''
  if (/network|fetch|timeout|ECONN|request failed/i.test(text)) return 'Could not reach Stellar. Check the internet and try again'
  return text.length > 0 && text.length < 160 ? text : 'Something went wrong. Please try again'
}

/** Re-renders on a slow clock, for "3 min ago" labels and expiry. */
export function useNow(everyMs = 20_000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}
