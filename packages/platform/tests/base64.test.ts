// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blobToDataUrl, bytesToDataUrl, fromBase64, toBase64 } from '../src/base64'

describe('base64', () => {
  it('encodes like Node, across the chunk boundary', () => {
    const bytes = Uint8Array.from({ length: 0x8000 * 2 + 7 }, (_, i) => (i * 31) & 0xff)
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
    expect(toBase64(new Uint8Array())).toBe('')
  })

  it('decodes what it encodes', () => {
    const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 0xff)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
    expect(fromBase64('')).toEqual(new Uint8Array())
  })

  it('bytesToDataUrl writes the type and the base64 of the bytes', () => {
    expect(bytesToDataUrl(new Uint8Array([1, 2, 3, 250]), 'image/png')).toBe(
      'data:image/png;base64,AQID+g==',
    )
    expect(bytesToDataUrl(new Uint8Array(), 'text/plain')).toBe('data:text/plain;base64,')
  })
})

/** FileReader is a browser API; Node has none, so the test brings a stand-in */
class FakeReader {
  static fail: DOMException | null = null
  result: string | null = null
  error: DOMException | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      if (FakeReader.fail) {
        this.error = FakeReader.fail
        this.onerror?.()
        return
      }
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`
      this.onload?.()
    })
  }
}

describe('blobToDataUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    FakeReader.fail = null
  })

  it("blobToDataUrl resolves with the reader's data URL", async () => {
    vi.stubGlobal('FileReader', FakeReader)
    const blob = new Blob([new Uint8Array([104, 105])], { type: 'text/plain' })
    await expect(blobToDataUrl(blob)).resolves.toBe('data:text/plain;base64,aGk=')
  })

  it("blobToDataUrl rejects with the reader's error", async () => {
    vi.stubGlobal('FileReader', FakeReader)
    FakeReader.fail = new DOMException('unreadable', 'NotReadableError')
    await expect(blobToDataUrl(new Blob(['x']))).rejects.toBe(FakeReader.fail)
  })
})
