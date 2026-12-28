import {concat, uintBytes} from './bytes.ts'

const MAX_MESSAGE = 16 * 1024

/** Split a message for a radio that carries small packets. The first packet starts with the length. */
export function toPackets(message: Uint8Array, packetSize: number): Uint8Array[] {
  if (!Number.isSafeInteger(packetSize) || packetSize < 1 || packetSize > 512) throw new Error('Invalid packet size')
  if (message.length === 0 || message.length > MAX_MESSAGE) throw new Error('Message size out of range')
  const framed = concat(uintBytes(BigInt(message.length), 2), message)
  const packets: Uint8Array[] = []
  for (let at = 0; at < framed.length; at += packetSize) packets.push(framed.slice(at, at + packetSize))
  return packets
}

/** Rebuilds messages from packets and refuses anything oversized. */
export class PacketReader {
  #buffer: Uint8Array = new Uint8Array(0)

  push(packet: Uint8Array): Uint8Array[] {
    this.#buffer = concat(this.#buffer, packet)
    const messages: Uint8Array[] = []
    while (this.#buffer.length >= 2) {
      const size = this.#buffer[0] * 256 + this.#buffer[1]
      if (size === 0 || size > MAX_MESSAGE) throw new Error('Message size out of range')
      if (this.#buffer.length < size + 2) break
      messages.push(this.#buffer.slice(2, size + 2))
      this.#buffer = this.#buffer.slice(size + 2)
    }
    return messages
  }
}
