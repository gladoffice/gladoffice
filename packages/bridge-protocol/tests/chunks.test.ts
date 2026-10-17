// SPDX-License-Identifier: Apache-2.0
// Hop C chunking (docs/spec/browser-bridge.md, Hop C).
import { describe, expect, it } from 'vitest'
import {
  CHUNK_DATA_BYTES,
  CHUNK_THRESHOLD_BYTES,
  NATIVE_MAX_FRAME_BYTES,
  chunkMessage,
  createReassembler,
  encodeNativeFrame,
  type BridgeMessage,
  type ChunkMessage,
  type ResultMessage,
} from '../src/index'

const utf8 = (text: string) => new TextEncoder().encode(text).byteLength
/** A result whose JSON text is exactly `bytes` long, padded with `fill`. */
function resultOf(bytes: number, fill = 'A'): ResultMessage {
  const base: ResultMessage = { v: 1, type: 'result', id: 'c1', reply: { ok: true, value: '' } }
  const pad = bytes - utf8(JSON.stringify(base))
  const value = fill.repeat(Math.floor(pad / utf8(JSON.stringify(fill).slice(1, -1))))
  return { ...base, reply: { ok: true, value } }
}
function roundTrip(message: BridgeMessage): BridgeMessage[] {
  const chunks = chunkMessage(message)
  const reassembler = createReassembler()
  const out = chunks.map((chunk) => reassembler.push(chunk))
  expect(out.slice(0, -1).every((result) => result === undefined)).toBe(true)
  expect(out.at(-1)).toEqual({ ok: true, message })
  return chunks
}
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

describe('hop C chunking', () => {
  it('chunking leaves a message at the threshold whole and splits one byte more', () => {
    const at = resultOf(CHUNK_THRESHOLD_BYTES)
    expect(utf8(JSON.stringify(at))).toBe(CHUNK_THRESHOLD_BYTES)
    expect(chunkMessage(at)).toEqual([at])
    const over = resultOf(CHUNK_THRESHOLD_BYTES + 1)
    expect(utf8(JSON.stringify(over))).toBe(CHUNK_THRESHOLD_BYTES + 1)
    const chunks = roundTrip(over)
    expect(chunks.length).toBe(2)
  })

  it('chunking round-trips a message around the 1 MB native limit in frames under it', () => {
    for (const size of [
      NATIVE_MAX_FRAME_BYTES - 1,
      NATIVE_MAX_FRAME_BYTES,
      NATIVE_MAX_FRAME_BYTES + 1,
      3 * NATIVE_MAX_FRAME_BYTES,
    ]) {
      const chunks = roundTrip(resultOf(size)) as ChunkMessage[]
      for (const chunk of chunks) {
        expect(encodeNativeFrame(chunk).byteLength - 4).toBeLessThanOrEqual(NATIVE_MAX_FRAME_BYTES)
        expect(chunk).toMatchObject({ type: 'chunk', id: chunks[0]!.id })
      }
      expect((chunks.at(-1) as ChunkMessage).last).toBe(true)
      expect(chunks.map((chunk) => (chunk as ChunkMessage).seq)).toEqual(chunks.map((_, i) => i))
    }
  })

  it('chunking sizes slices by their escaped form, for quotes, CJK and emoji', () => {
    for (const fill of ['"', '\\', '文', '😀', 'a😀"']) {
      const chunks = roundTrip(resultOf(2 * NATIVE_MAX_FRAME_BYTES, fill))
      for (const chunk of chunks as ChunkMessage[]) {
        expect(utf8(JSON.stringify(chunk.data))).toBeLessThanOrEqual(CHUNK_DATA_BYTES)
        expect(encodeNativeFrame(chunk).byteLength - 4).toBeLessThanOrEqual(NATIVE_MAX_FRAME_BYTES)
        // a pair is never split: no slice starts with the low half of one
        expect(isLowSurrogate(chunk.data.charCodeAt(0))).toBe(false)
      }
    }
  })

  it('chunks use a fresh id, not the message id', () => {
    const one = chunkMessage(resultOf(CHUNK_THRESHOLD_BYTES * 2)) as ChunkMessage[]
    const two = chunkMessage(resultOf(CHUNK_THRESHOLD_BYTES * 2)) as ChunkMessage[]
    expect(one[0]!.id).not.toBe('c1')
    expect(one[0]!.id).not.toBe(two[0]!.id)
    expect(chunkMessage(resultOf(CHUNK_THRESHOLD_BYTES * 2), { id: 'fixed' })[0]).toMatchObject({
      id: 'fixed',
    })
  })
})

describe('hop C reassembly', () => {
  const chunk = (id: string, seq: number, last: boolean, data: string): ChunkMessage => ({
    v: 1,
    type: 'chunk',
    id,
    seq,
    last,
    data,
  })
  const text = JSON.stringify({ v: 1, type: 'cancel', id: 'c1' })

  it('reassembly passes whole messages through and keeps interleaved messages apart', () => {
    const reassembler = createReassembler()
    const bye: BridgeMessage = { v: 1, type: 'bye', reason: 'closed' }
    expect(reassembler.push(bye)).toEqual({ ok: true, message: bye })
    expect(reassembler.push(chunk('a', 0, false, text.slice(0, 10)))).toBeUndefined()
    expect(reassembler.push(chunk('b', 0, false, text.slice(0, 4)))).toBeUndefined()
    expect(reassembler.push(chunk('a', 1, true, text.slice(10)))).toEqual({
      ok: true,
      message: JSON.parse(text),
    })
    expect(reassembler.push(chunk('b', 1, true, text.slice(4)))).toMatchObject({ ok: true })
  })

  it('reassembly refuses chunks out of order, a missing start and nested chunks', () => {
    const reassembler = createReassembler()
    expect(reassembler.push(chunk('a', 1, true, text))).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    reassembler.push(chunk('b', 0, false, text.slice(0, 5)))
    expect(reassembler.push(chunk('b', 2, true, text.slice(5)))).toMatchObject({ ok: false })
    const nested = JSON.stringify(chunk('x', 0, true, '{}'))
    expect(reassembler.push(chunk('c', 0, true, nested))).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect(reassembler.push(chunk('d', 0, true, '{"v":1,"type":"nope"}'))).toMatchObject({
      ok: false,
    })
  })

  it('reassembly limits the pending messages and their size', () => {
    const reassembler = createReassembler({ maxPending: 2, maxBytes: 16 })
    reassembler.push(chunk('a', 0, false, '{'))
    reassembler.push(chunk('b', 0, false, '{'))
    expect(reassembler.push(chunk('c', 0, false, '{'))).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect(reassembler.push(chunk('a', 1, false, 'x'.repeat(20)))).toMatchObject({
      ok: false,
      reason: 'too-large',
    })
    reassembler.clear()
    expect(reassembler.push(chunk('b', 1, true, '}'))).toMatchObject({ ok: false })
  })
})
