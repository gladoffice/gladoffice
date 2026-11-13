// SPDX-License-Identifier: Apache-2.0
/**
 * WOFF 1.0 to sfnt: each table inflated with the browser's own zlib (`DecompressionStream`)
 * into its stated length, at most 256 MB in all (security review 2026-11-13).
 */
import { FontError, tagOf, writeSfnt } from './sfnt'

/** the tables a WOFF may state in all: far past any real font (CJK fonts are tens of MB) */
const MAX_TOTAL = 256 * 1024 * 1024

/** a table inflated into its stated length; stopped (never held) once it passes it */
async function inflate(bytes: Uint8Array, length: number): Promise<Uint8Array> {
  const reader = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes as Uint8Array<ArrayBuffer>)
      controller.close()
    },
  })
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader()
  const out = new Uint8Array(length)
  let at = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (at + value.length > length) {
        await reader.cancel()
        throw new FontError('corrupt')
      }
      out.set(value, at)
      at += value.length
    }
  } catch (error) {
    if (error instanceof FontError) throw error
    throw new FontError('corrupt')
  }
  if (at !== length) throw new FontError('corrupt')
  return out
}

export async function woffToSfnt(woff: Uint8Array): Promise<Uint8Array> {
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength)
  if (woff.length < 44 || tagOf(view, 0) !== 'wOFF') throw new FontError('unknown')
  const flavor = view.getUint32(4)
  const count = view.getUint16(12)
  const tables = new Map<string, Uint8Array>()
  let total = 0
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20
    if (at + 20 > woff.length) throw new FontError('corrupt')
    const offset = view.getUint32(at + 4)
    const packed = view.getUint32(at + 8)
    const length = view.getUint32(at + 12)
    total += length
    if (offset + packed > woff.length || packed > length || total > MAX_TOTAL)
      throw new FontError('corrupt')
    const data = woff.subarray(offset, offset + packed)
    tables.set(tagOf(view, at), packed < length ? await inflate(data, length) : data)
  }
  return writeSfnt(flavor, tables)
}
