// SPDX-License-Identifier: Apache-2.0
// Hop B (NDJSON) and hop C (native messaging) framing (docs/spec/browser-bridge.md).
import { describe, expect, it } from 'vitest'
import {
  createLineDecoder,
  createNativeFrameDecoder,
  encodeLine,
  encodeNativeFrame,
  type BridgeMessage,
  type ParseResult,
} from '../src/index'

const hello: BridgeMessage = {
  v: 1,
  type: 'hello',
  client: { name: 'Codex 文档 😀', version: '1' },
}
const cancel: BridgeMessage = { v: 1, type: 'cancel', id: 'c1' }
const bytes = (text: string) => new TextEncoder().encode(text)
function collect() {
  const results: ParseResult[] = []
  return { results, onResult: (result: ParseResult) => results.push(result) }
}
const messages = (results: ParseResult[]) =>
  results.map((result) => (result.ok ? result.message : result.reason))

describe('NDJSON framing', () => {
  it('NDJSON decoder joins a message split across partial reads, even inside a character', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult)
    const stream = bytes(encodeLine(hello) + encodeLine(cancel))
    // split inside the four-byte emoji, inside the CJK text and right before the newline
    const emoji = stream.indexOf(0xf0)
    const cuts = [3, emoji + 1, emoji + 3, stream.indexOf(0x0a)]
    let from = 0
    for (const cut of [...cuts, stream.length]) {
      decoder.push(stream.subarray(from, cut))
      from = cut
    }
    expect(messages(results)).toEqual([hello, cancel])
  })

  it('NDJSON decoder reads several messages in one read and skips empty lines', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult)
    decoder.push(`\n${encodeLine(cancel)}\r\n${JSON.stringify(hello)}\r\n\n`)
    expect(messages(results)).toEqual([cancel, hello])
  })

  it('NDJSON decoder copies bytes it keeps, so a reused read buffer is safe', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult)
    const line = bytes(encodeLine(cancel))
    const buffer = new Uint8Array(line.length)
    buffer.set(line.subarray(0, 5))
    decoder.push(buffer.subarray(0, 5))
    buffer.fill(0x41)
    buffer.set(line.subarray(5), 0)
    decoder.push(buffer.subarray(0, line.length - 5))
    expect(messages(results)).toEqual([cancel])
  })

  it('NDJSON decoder reports bad lines and keeps reading', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult)
    decoder.push('not json\n')
    decoder.push(new Uint8Array([0xff, 0xfe, 0x0a]))
    decoder.push(encodeLine(cancel))
    expect(messages(results)).toEqual(['invalid', 'invalid', cancel])
  })

  it('NDJSON decoder stops at an oversize line', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult, { maxBytes: 64 })
    decoder.push('{"v":1,"type":"bye","reason":"')
    decoder.push('x'.repeat(40))
    decoder.push('"}\n')
    decoder.push(encodeLine(cancel))
    expect(messages(results)).toEqual(['too-large'])
  })

  it('NDJSON decoder reports a stream that ends inside a message', () => {
    const { results, onResult } = collect()
    const decoder = createLineDecoder(onResult)
    decoder.push(encodeLine(cancel) + '{"v":1')
    decoder.end()
    decoder.push(encodeLine(cancel))
    expect(messages(results)).toEqual([cancel, 'invalid'])
  })
})

describe('native messaging framing', () => {
  it('native frames carry a little-endian length and round-trip across partial reads', () => {
    const frame = encodeNativeFrame(hello)
    const body = bytes(JSON.stringify(hello))
    expect(new DataView(frame.buffer).getUint32(0, true)).toBe(body.length)
    const { results, onResult } = collect()
    const decoder = createNativeFrameDecoder(onResult)
    const stream = new Uint8Array([...frame, ...encodeNativeFrame(cancel)])
    // byte by byte through the first prefix, then the rest in uneven pieces
    for (let at = 0; at < 6; at += 1) decoder.push(stream.subarray(at, at + 1))
    decoder.push(stream.subarray(6, 20))
    decoder.push(stream.subarray(20))
    expect(messages(results)).toEqual([hello, cancel])
  })

  it('native frame decoder refuses a frame longer than the limit', () => {
    const { results, onResult } = collect()
    const decoder = createNativeFrameDecoder(onResult, { maxBytes: 16 })
    decoder.push(encodeNativeFrame(hello))
    decoder.push(encodeNativeFrame(cancel))
    expect(messages(results)).toEqual(['too-large'])
  })
})
