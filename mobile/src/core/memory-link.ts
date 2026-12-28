import type {Link} from './protocol.ts'

/** Two ends of a pretend radio link inside one program. For tests and the browser demo. */
export function memoryLink(deliver: (run: () => void) => void = run => run()): [Link, Link] {
  let open = true
  const ends = [0, 1].map(() => ({
    message: null as ((bytes: Uint8Array) => void) | null, waiting: [] as Uint8Array[], close: [] as (() => void)[],
  }))
  const side = (own: number): Link => {
    const [here, there] = [ends[own], ends[1 - own]]
    return {
      send: bytes => {
        if (!open) return
        const copy = bytes.slice()
        deliver(() => there.message ? there.message(copy) : void there.waiting.push(copy))
      },
      onMessage: handler => {
        here.message = handler
        for (const bytes of here.waiting.splice(0)) handler(bytes)
      },
      onClose: handler => void here.close.push(handler),
      close: () => {
        if (!open) return
        open = false
        deliver(() => there.close.forEach(handler => handler()))
      },
    }
  }
  return [side(0), side(1)]
}
