import type {PhoneScreen} from './platform.ts'

/** Several screens can ask at once. The phone goes back to normal when the last of them is done. */
export function screenHolds(apply: (awake: boolean, bright: boolean) => void): PhoneScreen {
  const holds = new Set<{bright: boolean}>()
  let shown = ''
  const show = () => {
    const bright = [...holds].some(hold => hold.bright)
    const next = `${holds.size > 0}/${bright}`
    if (next !== shown) apply(holds.size > 0, bright)
    shown = next
  }
  return {
    hold(bright) {
      const mine = {bright}
      holds.add(mine)
      show()
      return () => {
        holds.delete(mine)
        show()
      }
    },
  }
}
