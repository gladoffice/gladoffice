// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { decodeEmbeddedFonts, type EmbeddedFont } from '@gladoffice/pptx-artboard/embedded-fonts'
import { decodeFontsOffPage } from './decodeFonts'

const ttf = (): Uint8Array => {
  // the smallest table directory decodeEmbeddedFont accepts: one empty table
  const bytes = new Uint8Array(28)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, 1)
  view.setUint32(12, 0x68656164)
  view.setUint32(20, 28)
  return bytes
}

/** A worker that decodes in this thread, as the real one does in its own. */
class LocalWorker extends EventTarget {
  terminated = false
  received: EmbeddedFont[] = []
  postMessage(files: EmbeddedFont[]) {
    this.received = structuredClone(files)
    queueMicrotask(() =>
      this.dispatchEvent(new MessageEvent('message', { data: decodeEmbeddedFonts(this.received) })),
    )
  }
  terminate() {
    this.terminated = true
  }
}

describe('embedded font decoding', () => {
  const files = (): EmbeddedFont[] => [
    { family: 'Good', bold: false, italic: false, bytes: ttf() },
    { family: 'Bad', bold: true, italic: false, bytes: new Uint8Array([1, 2, 3]) },
  ]

  it('decodes in a worker and leaves the stored bytes usable', async () => {
    const worker = new LocalWorker()
    const stored = files()
    const fonts = await decodeFontsOffPage(() => worker as unknown as Worker)(stored)
    expect(fonts.map((f) => f.family)).toEqual(['Good'])
    expect(worker.received).toHaveLength(2)
    expect(worker.terminated).toBe(true)
    expect(stored[0]!.bytes.byteLength).toBe(28)
  })

  it('decodes on the page without a worker, or when the worker fails', async () => {
    expect((await decodeFontsOffPage(() => null)(files())).map((f) => f.family)).toEqual(['Good'])
    const broken = new LocalWorker()
    broken.postMessage = vi.fn(() => queueMicrotask(() => broken.dispatchEvent(new Event('error'))))
    const fonts = await decodeFontsOffPage(() => broken as unknown as Worker)(files())
    expect(fonts.map((f) => f.family)).toEqual(['Good'])
    expect(broken.terminated).toBe(true)
  })
})
