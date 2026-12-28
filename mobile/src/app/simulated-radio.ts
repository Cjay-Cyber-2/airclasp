import type {Link} from '../core/protocol.ts'
import {memoryLink} from '../core/memory-link.ts'
import type {Peer, Radio} from './platform.ts'

type Listener = {self: Omit<Peer, 'id'>; onLink: (link: Link) => void}
const DELAY_MS = 60

/**
 * Stands in for Bluetooth between the two phones on the browser demo page. It carries the
 * same sealed messages, but it says nothing about how real radios behave.
 */
export class SimulatedAir {
  #listeners = new Map<string, Listener>()
  #finders = new Set<() => void>()

  radio(id: string): Radio {
    const changed = () => this.#finders.forEach(update => update())
    return {
      simulated: true,
      prepare: async () => {},
      listen: (self, onLink) => {
        this.#listeners.set(id, {self, onLink})
        changed()
        return () => {
          this.#listeners.delete(id)
          changed()
        }
      },
      find: onPeers => {
        const update = () => onPeers([...this.#listeners]
          .filter(([peer]) => peer !== id).map(([peer, {self}]) => ({id: peer, ...self})))
        this.#finders.add(update)
        update()
        return () => void this.#finders.delete(update)
      },
      connect: async peer => {
        const listener = this.#listeners.get(peer)
        if (!listener) throw new Error('They are no longer nearby')
        const [here, there] = memoryLink(run => setTimeout(run, DELAY_MS))
        listener.onLink(there)
        return here
      },
    }
  }
}
