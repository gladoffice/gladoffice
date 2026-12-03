// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  blobOf,
  blobToDataUrl,
  bytesToDataUrl,
  dataUrlBytes,
  fromBase64,
  parseDataUrl,
  toBase64,
} from '../src/base64'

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

  it("uses the engine's own base64 methods where it has them", () => {
    const native = Uint8Array as unknown as { fromBase64?: unknown }
    const proto = Uint8Array.prototype as unknown as { toBase64?: unknown }
    const had = { from: native.fromBase64, to: proto.toBase64 }
    const from = vi.fn((text: string) => new Uint8Array(Buffer.from(text, 'base64')))
    const to = vi.fn(function (this: Uint8Array) {
      return Buffer.from(this).toString('base64')
    })
    native.fromBase64 = from
    proto.toBase64 = to
    try {
      expect(toBase64(new Uint8Array([1, 2, 3, 250]))).toBe('AQID+g==')
      expect([...fromBase64('AQID+g==')]).toEqual([1, 2, 3, 250])
      expect(from).toHaveBeenCalledOnce()
      expect(to).toHaveBeenCalledOnce()
    } finally {
      if (had.from === undefined) delete native.fromBase64
      else native.fromBase64 = had.from
      if (had.to === undefined) delete proto.toBase64
      else proto.toBase64 = had.to
    }
  })

  it('decodes like Node without them, and refuses text that is not base64', () => {
    for (const length of [0, 1, 2, 3, 255, 0x8000 + 1, 300_000]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 131 + 7) & 0xff)
      const text = Buffer.from(bytes).toString('base64')
      const decoded = fromBase64(text)
      expect(decoded).toBeInstanceOf(Uint8Array)
      expect(Buffer.from(decoded).equals(Buffer.from(bytes))).toBe(true)
      expect(toBase64(bytes)).toBe(text)
    }
    expect(() => fromBase64('not base64!')).toThrow()
  })

  it('blobOf reads base64 and percent-encoded data URLs byte for byte', async () => {
    const png = await blobOf('data:image/png;base64,AQID+g==')
    expect(png.type).toBe('image/png')
    expect([...new Uint8Array(await png.arrayBuffer())]).toEqual([1, 2, 3, 250])
    const svg = await blobOf('data:image/svg+xml,%3Csvg%3E%E2%9C%93%3C%2Fsvg%3E')
    expect(svg.type).toBe('image/svg+xml')
    expect(await svg.text()).toBe('<svg>✓</svg>')
  })

  it('blobOf decodes a data URL with media type parameters, never fetching it', async () => {
    const fetch = vi.fn(async () => {
      throw new Error('a data URL must not be fetched (the Content-Security-Policy)')
    })
    vi.stubGlobal('fetch', fetch)
    try {
      const clip = await blobOf('data:video/mp4;codecs=avc1;base64,AQID+g==')
      expect(clip.type).toBe('video/mp4')
      expect([...new Uint8Array(await clip.arrayBuffer())]).toEqual([1, 2, 3, 250])
      // a codecs list with a comma, quoted, as `bytesToDataUrl` writes it
      const both = await blobOf(
        bytesToDataUrl(new Uint8Array([0, 1, 2]), 'video/mp4;codecs="avc1,mp4a.40.2"'),
      )
      expect([...new Uint8Array(await both.arrayBuffer())]).toEqual([0, 1, 2])
      const text = await blobOf('data:text/plain;charset=utf-8,%E2%9C%93')
      expect(await text.text()).toBe('✓')
      // an escaped quote inside a quoted value does not end it
      const escaped = await blobOf('data:audio/mp4;name="take\\"1,left";base64,AQID')
      expect([...new Uint8Array(await escaped.arrayBuffer())]).toEqual([1, 2, 3])
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('parseDataUrl reads RFC 2397 with quoted values and escapes', () => {
    expect(parseDataUrl('data:video/mp4;codecs="avc1,mp4a.40.2";base64,AQID')).toEqual({
      type: 'video/mp4',
      base64: true,
      data: 'AQID',
    })
    expect(parseDataUrl('data:audio/mp4;name="take\\"1,left";base64,AQID')).toEqual({
      type: 'audio/mp4',
      base64: true,
      data: 'AQID',
    })
    expect(parseDataUrl('data:,hello')).toEqual({ type: '', base64: false, data: 'hello' })
    expect(parseDataUrl('data:text/plain;charset=utf-8,%E2%9C%93')).toMatchObject({
      base64: false,
      data: '%E2%9C%93',
    })
    // `base64` as a parameter's value is not the base64 flag
    expect(parseDataUrl('data:text/plain;x=base64,AQID')).toMatchObject({ base64: false })
    expect(parseDataUrl('blob:https://example/1')).toBeNull()
    expect(dataUrlBytes('data:video/mp4;codecs="avc1,mp4a.40.2";base64,AQID')).toEqual(
      new Uint8Array([1, 2, 3]),
    )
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
