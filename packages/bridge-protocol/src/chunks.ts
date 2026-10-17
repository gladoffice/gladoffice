// SPDX-License-Identifier: Apache-2.0
// Hop C chunking (docs/spec/browser-bridge.md, Hop C): Chrome refuses a native host
// message over 1 MB, so a long message travels as `chunk` messages, each carrying a slice
// of its JSON text. The same helpers serve both directions.
import {
  CHUNK_DATA_BYTES,
  CHUNK_THRESHOLD_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_PENDING_CHUNKED,
  PROTOCOL_VERSION,
} from './constants'
import {
  parseMessageText,
  serializeMessage,
  utf8Length,
  type BridgeMessage,
  type ChunkMessage,
  type ParseResult,
} from './messages'

export interface ChunkOptions {
  /** Chunk a message whose JSON text is longer than this many UTF-8 bytes. */
  thresholdBytes?: number
  /** The most UTF-8 bytes a chunk's `data` takes inside the chunk's JSON (quotes included). */
  dataBytes?: number
  /** The chunks' shared id; default a fresh random UUID (never the message's own id). */
  id?: string
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff

/**
 * The message as it goes on hop C: itself when short, else `chunk` messages in order.
 * Slices never split a surrogate pair, and each one is sized by its escaped JSON form,
 * so quotes, backslashes and non-ASCII text cannot push a chunk over the limit.
 * Throws `BridgeProtocolError` when the message is larger than `MAX_MESSAGE_BYTES`.
 */
export function chunkMessage(message: BridgeMessage, options: ChunkOptions = {}): BridgeMessage[] {
  const threshold = options.thresholdBytes ?? CHUNK_THRESHOLD_BYTES
  const budget = options.dataBytes ?? CHUNK_DATA_BYTES
  const text = serializeMessage(message)
  if (text.length <= threshold && utf8Length(text) <= threshold) return [message]
  if (budget < 8) throw new RangeError('dataBytes is too small.')
  const id = options.id ?? globalThis.crypto.randomUUID()
  const chunks: ChunkMessage[] = []
  let start = 0
  while (start < text.length) {
    let count = Math.min(text.length - start, budget)
    for (;;) {
      // a pair stays whole: its high half never ends a slice
      if (start + count < text.length && isHighSurrogate(text.charCodeAt(start + count - 1)))
        count = count > 1 ? count - 1 : 2
      const size = utf8Length(JSON.stringify(text.slice(start, start + count)))
      if (size <= budget) break
      count = Math.max(1, Math.floor((count * budget) / size) - 2)
    }
    const end = start + count
    chunks.push({
      v: PROTOCOL_VERSION,
      type: 'chunk',
      id,
      seq: chunks.length,
      last: end >= text.length,
      data: text.slice(start, end),
    })
    start = end
  }
  return chunks
}

export interface Reassembler {
  /**
   * A received message: a whole one comes straight back; a chunk answers undefined until
   * its last one, then the rebuilt message (validated) or why it was refused.
   */
  push(message: BridgeMessage): ParseResult | undefined
  /** Drop partly received messages (the connection ended). */
  clear(): void
}
export interface ReassemblerOptions {
  /** Default `MAX_MESSAGE_BYTES`. */
  maxBytes?: number
  /** Partly received messages kept at once; default `MAX_PENDING_CHUNKED`. */
  maxPending?: number
}

export function createReassembler(options: ReassemblerOptions = {}): Reassembler {
  const maxBytes = options.maxBytes ?? MAX_MESSAGE_BYTES
  const maxPending = options.maxPending ?? MAX_PENDING_CHUNKED
  const pending = new Map<string, { parts: string[]; bytes: number }>()
  const refuse = (message: string): ParseResult => ({ ok: false, reason: 'invalid', message })
  return {
    push(message) {
      if (message.type !== 'chunk') return { ok: true, message }
      let entry = pending.get(message.id)
      if (!entry) {
        if (message.seq !== 0) return refuse('A chunked message must start at seq 0.')
        if (pending.size >= maxPending) return refuse('Too many chunked messages at once.')
        entry = { parts: [], bytes: 0 }
        pending.set(message.id, entry)
      }
      if (message.seq !== entry.parts.length) {
        pending.delete(message.id)
        return refuse('Chunks arrived out of order.')
      }
      entry.parts.push(message.data)
      entry.bytes += utf8Length(message.data)
      if (entry.bytes > maxBytes) {
        pending.delete(message.id)
        return { ok: false, reason: 'too-large', message: 'The message is too large.' }
      }
      if (!message.last) return undefined
      pending.delete(message.id)
      const result = parseMessageText(entry.parts.join(''), maxBytes)
      if (result.ok && result.message.type === 'chunk')
        return refuse('A chunk cannot carry another chunk.')
      return result
    },
    clear() {
      pending.clear()
    },
  }
}
