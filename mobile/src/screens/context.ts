import {createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentType} from 'react'
import type {Hint, ScanMode} from '../core/scan.ts'
import type {PalmCode} from '../core/palm.ts'
import type {WalletState} from '../core/wallet.ts'
import type {Phone} from '../app/phone.ts'

export type ScannerProps = {
  mode: ScanMode
  onHint: (hint: Hint, captured: number) => void
  onPalms: (palms: PalmCode[], simulated: boolean) => void
  onError: (reason: 'denied' | 'missing' | 'busy' | 'failed') => void
}

export type Route =
  | {name: 'profile'} | {name: 'home'} | {name: 'history'} | {name: 'reserve'} | {name: 'fund'} | {name: 'enroll'}
  | {name: 'send'} | {name: 'receive'} | {name: 'receipt'; direction: 'in' | 'out'; id: string}

export type AppContext = {
  phone: Phone
  Scanner: ComponentType<ScannerProps>
  go(route: Route): void
  openLink(url: string): void
}

const Context = createContext<AppContext | null>(null)
export const AppProvider = Context.Provider
export const useApp = () => useContext(Context)!

export function useWallet(): WalletState {
  const {wallet} = useApp().phone
  return useSyncExternalStore(wallet.subscribe, () => wallet.state)
}

export function useOnline(): boolean {
  const {platform} = useApp().phone
  return useSyncExternalStore(change => platform.onOnline(change), () => platform.online())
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
