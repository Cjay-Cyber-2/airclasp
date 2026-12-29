/** What the screens show while another app is asked to approve something. */
export type WalletWait = {detail?: string; again?: () => void; cancel: () => void}

let current: WalletWait | null = null
const listeners = new Set<() => void>()
export const walletWait = {
  get: () => current,
  set(next: WalletWait | null) {
    current = next
    listeners.forEach(tell => tell())
  },
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  },
}
