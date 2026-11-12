// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// WebP only where the browser's canvas writes it (Safari's writes PNG when asked for WebP):
// a file is never saved under a type it is not.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canEncode, encodeAs } from '../src/convert'
import { offeredFormats } from '../src/shell.svelte'

afterEach(() => vi.unstubAllGlobals())

/**
 * a canvas whose encoder writes `writes(type)` for each type asked; like Chromium's, it
 * refuses to encode before a rendering context was asked for
 */
function canvas(writes: (type: string) => string) {
  vi.stubGlobal('ImageData', class {})
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      context = false
      getContext() {
        this.context = true
        return { putImageData() {}, fillRect() {}, drawImage() {} }
      }
      async convertToBlob({ type = 'image/png' }: { type?: string } = {}) {
        if (!this.context)
          throw new DOMException('OffscreenCanvas has no rendering context', 'InvalidStateError')
        return new Blob([new Uint8Array([1])], { type: writes(type) })
      }
    },
  )
}

const p = { width: 1, height: 1, data: new Uint8ClampedArray(4) }

describe('WebP', () => {
  it('WebP is offered and written only where the browser encodes it', async () => {
    // Safari: PNG for a WebP request
    canvas((type) => (type === 'image/webp' ? 'image/png' : type))
    expect((await offeredFormats()).map((f) => f.id)).not.toContain('webp')
    expect(await canEncode('webp')).toBe(false)
    await expect(encodeAs(p, 'webp')).rejects.toMatchObject({ name: 'WebpUnsupported' })
    expect((await encodeAs(p, 'png')).type).toBe('image/png')
    expect((await encodeAs(p, 'jpeg')).type).toBe('image/jpeg')

    // a browser that writes WebP
    canvas((type) => type)
    expect((await offeredFormats()).map((f) => f.id)).toContain('webp')
    expect(await canEncode('webp')).toBe(true)
    expect((await encodeAs(p, 'webp', 80)).type).toBe('image/webp')
  })

  it('WebP is offered where a canvas encodes only after its context was asked for', async () => {
    // Chromium: convertToBlob throws InvalidStateError on a canvas without a context
    canvas((type) => type)
    expect((await offeredFormats()).map((f) => f.id)).toContain('webp')
    expect(await canEncode('webp')).toBe(true)
  })

  it('a JPEG the browser does not write is not labelled as one', async () => {
    canvas(() => 'image/png')
    await expect(encodeAs(p, 'jpeg')).rejects.toThrow(/wrote image\/png for image\/jpeg/)
  })
})
