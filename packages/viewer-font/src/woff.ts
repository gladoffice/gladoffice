// SPDX-License-Identifier: Apache-2.0
/** WOFF 1.0 to sfnt: each table inflated with the browser's own zlib (`DecompressionStream`). */
import { FontError, tagOf, writeSfnt } from './sfnt'

async function inflate(bytes: Uint8Array, length: number): Promise<Uint8Array> {
  const stream = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes as Uint8Array<ArrayBuffer>)
      controller.close()
    },
  }).pipeThrough(new DecompressionStream('deflate'))
  const out = new Uint8Array(await new Response(stream).arrayBuffer())
  if (out.length !== length) throw new FontError('corrupt')
  return out
}

export async function woffToSfnt(woff: Uint8Array): Promise<Uint8Array> {
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength)
  if (woff.length < 44 || tagOf(view, 0) !== 'wOFF') throw new FontError('unknown')
  const flavor = view.getUint32(4)
  const count = view.getUint16(12)
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20
    if (at + 20 > woff.length) throw new FontError('corrupt')
    const offset = view.getUint32(at + 4)
    const packed = view.getUint32(at + 8)
    const length = view.getUint32(at + 12)
    if (offset + packed > woff.length || packed > length) throw new FontError('corrupt')
    const data = woff.subarray(offset, offset + packed)
    tables.set(tagOf(view, at), packed < length ? await inflate(data, length) : data)
  }
  return writeSfnt(flavor, tables)
}
