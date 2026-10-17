// SPDX-License-Identifier: Apache-2.0
// Framing of the byte-stream hops (docs/spec/browser-bridge.md): newline-delimited JSON on
// the local socket (hop B) and the native-messaging length prefix (hop C, host side).
import { MAX_MESSAGE_BYTES } from './constants'
import {
  parseMessageText,
  serializeMessage,
  type BridgeMessage,
  type ParseResult,
} from './messages'

export interface StreamDecoder {
  /** Feed bytes as they arrive; whole messages are reported as soon as they are complete. */
  push(chunk: Uint8Array | string): void
  /**
   * The stream ended. Bytes of an unfinished message are reported as an `invalid` failure
   * (a socket client that died mid-line), then the decoder ignores further input.
   */
  end(): void
}
export interface DecoderOptions {
  /** Default `MAX_MESSAGE_BYTES`. */
  maxBytes?: number
}

const encoder = new TextEncoder()
const NEWLINE = 0x0a
const tooLarge: ParseResult = {
  ok: false,
  reason: 'too-large',
  message: 'The message is too large.',
}

function concat(parts: Uint8Array[], length: number): Uint8Array {
  if (parts.length === 1) return parts[0]!
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}
/** Strict UTF-8: a message with broken text is invalid, not silently repaired. */
function decodeText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}
const parseBytes = (bytes: Uint8Array, maxBytes: number): ParseResult => {
  const text = decodeText(bytes)
  return text === undefined
    ? { ok: false, reason: 'invalid', message: 'The message is not UTF-8.' }
    : parseMessageText(text, maxBytes)
}
const bytesOf = (chunk: Uint8Array | string) =>
  typeof chunk === 'string' ? encoder.encode(chunk) : chunk

// ---- hop B: newline-delimited JSON ----

/** One message as a line of NDJSON. Throws `BridgeProtocolError` when it is too large. */
export const encodeLine = (message: BridgeMessage): string => `${serializeMessage(message)}\n`

/**
 * Split a byte stream into NDJSON messages. A line may arrive in any number of pieces,
 * split anywhere (even inside a UTF-8 character: a newline byte never occurs inside one).
 * Empty lines are skipped. A line longer than `maxBytes` is reported as `too-large` once
 * and the decoder stops: the caller sends `bye` and closes the connection.
 */
export function createLineDecoder(
  onResult: (result: ParseResult) => void,
  options: DecoderOptions = {},
): StreamDecoder {
  const maxBytes = options.maxBytes ?? MAX_MESSAGE_BYTES
  let parts: Uint8Array[] = []
  let length = 0
  let stopped = false
  const line = (bytes: Uint8Array) => {
    // tolerate CRLF from hand-written clients
    const end = bytes.byteLength > 0 && bytes[bytes.byteLength - 1] === 0x0d ? -1 : undefined
    const body = end ? bytes.subarray(0, end) : bytes
    if (body.byteLength > 0) onResult(parseBytes(body, maxBytes))
  }
  return {
    push(chunk) {
      if (stopped) return
      let bytes = bytesOf(chunk)
      for (;;) {
        const at = bytes.indexOf(NEWLINE)
        const piece = at < 0 ? bytes : bytes.subarray(0, at)
        if (length + piece.byteLength > maxBytes + 1) {
          stopped = true
          parts = []
          onResult(tooLarge)
          return
        }
        if (at < 0) {
          if (piece.byteLength) {
            // keep a copy: the caller may reuse its buffer
            parts.push(piece.slice())
            length += piece.byteLength
          }
          return
        }
        parts.push(piece)
        line(concat(parts, length + piece.byteLength))
        parts = []
        length = 0
        bytes = bytes.subarray(at + 1)
        if (stopped) return
      }
    },
    end() {
      if (stopped) return
      stopped = true
      if (length > 0)
        onResult({ ok: false, reason: 'invalid', message: 'The stream ended inside a message.' })
      parts = []
    },
  }
}

// ---- hop C: native messaging (u32 length, little-endian, then UTF-8 JSON) ----

/**
 * One native-messaging frame. Chrome and Firefox use the platform's byte order, which is
 * little-endian on every platform they support. Long messages are chunked first
 * (`chunkMessage`). Throws `BridgeProtocolError` when the message is too large.
 */
export function encodeNativeFrame(message: BridgeMessage): Uint8Array {
  const body = encoder.encode(serializeMessage(message))
  const frame = new Uint8Array(4 + body.byteLength)
  new DataView(frame.buffer).setUint32(0, body.byteLength, true)
  frame.set(body, 4)
  return frame
}

/**
 * Split the browser's stdin stream into native-messaging frames. A frame whose length
 * prefix is over `maxBytes` is reported as `too-large` and the decoder stops.
 */
export function createNativeFrameDecoder(
  onResult: (result: ParseResult) => void,
  options: DecoderOptions = {},
): StreamDecoder {
  const maxBytes = options.maxBytes ?? MAX_MESSAGE_BYTES
  let parts: Uint8Array[] = []
  let length = 0
  let stopped = false
  /** The length prefix, read from the first four buffered bytes (which may be split). */
  const prefix = () => {
    const head = new Uint8Array(4)
    let filled = 0
    for (const part of parts) {
      const take = Math.min(4 - filled, part.byteLength)
      head.set(part.subarray(0, take), filled)
      filled += take
      if (filled === 4) break
    }
    return new DataView(head.buffer).getUint32(0, true)
  }
  return {
    push(chunk) {
      if (stopped) return
      const piece = bytesOf(chunk)
      if (piece.byteLength) {
        // keep a copy: the caller may reuse its buffer
        parts.push(piece.slice())
        length += piece.byteLength
      }
      for (;;) {
        if (length < 4) return
        const size = prefix()
        if (size > maxBytes) {
          stopped = true
          parts = []
          onResult(tooLarge)
          return
        }
        // copy the buffered pieces together only once the whole frame is here
        if (length < 4 + size) return
        const buffer = concat(parts, length)
        const rest = buffer.subarray(4 + size)
        parts = rest.byteLength ? [rest] : []
        length = rest.byteLength
        onResult(parseBytes(buffer.subarray(4, 4 + size), maxBytes))
        if (stopped) return
      }
    },
    end() {
      if (stopped) return
      stopped = true
      if (length > 0)
        onResult({ ok: false, reason: 'invalid', message: 'The stream ended inside a message.' })
      parts = []
    },
  }
}
