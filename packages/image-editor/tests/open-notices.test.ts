// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the Image tab says when it opens a file (docs/spec/image-editor.md, Document and
// Formats): an image over 4096 px opens scaled down, says so once and counts as unsaved; a
// file that is no image fails with the editor's own translated message; a PNG or JPEG cut
// short says so once.
import { writePsdUint8Array } from 'ag-psd'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { encodePng } from '@gladoffice/platform/png'
import { writePng16 } from '@gladoffice/platform/png16'
import { mountEditor } from '../src/shell.svelte'
import { exifBlock, icc, jpegFile } from './file-parts'
import { at, press, solid, stubBrowser } from './harness'
import { webpChunks } from '@gladoffice/ooxml-repair/webp'
import { webpLossless } from '../src/formats/webp-lossless'
import { decodePsd, encodePsd } from '../src/formats/psd'

// the format worker's answers, without a worker
vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/**
 * the browser's decoder as a stub: every file is an image of `width` × `height`; a canvas
 * larger than `canvasArea` gives a context that draws nothing, as Chromium's does
 */
function stubDecoder(width: number, height: number, canvasArea = Infinity) {
  // the File menu's popovers, which jsdom lacks
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  vi.stubGlobal('createImageBitmap', async () => ({ width, height, close() {} }))
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        const live = this.width * this.height <= canvasArea
        let filled = false
        return {
          drawImage() {},
          putImageData() {},
          clearRect() {},
          fillRect() {
            filled = live
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4).fill(filled ? 255 : 0),
          }),
        }
      }
      async convertToBlob(options?: { type?: string }) {
        return new Blob([new Uint8Array([1, 2, 3])], { type: options?.type ?? 'image/png' })
      }
    },
  )
}

function contextFor(name: string, bytes: Uint8Array, mimeType: string) {
  return {
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onSaveAsFirst: vi.fn(),
    exportFile: async () => {},
    file: { id: 'f', name, bytes, mimeType, lastModified: 1 },
  } as unknown as EditorContext & {
    onDirty: ReturnType<typeof vi.fn>
    onSaveAsFirst: ReturnType<typeof vi.fn>
  }
}

const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9,
])
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

describe('opening notices', () => {
  it('an image larger than 4096 px opens scaled down, says so and counts as unsaved', async () => {
    stubBrowser()
    stubDecoder(9000, 7000)
    const container = document.createElement('div')
    document.body.append(container)
    const context = contextFor('huge.jpg', JPEG, 'image/jpeg')
    const handle = await mountEditor(container, context)
    expect(context.onDirty).toHaveBeenCalledWith(true)
    await vi.waitFor(() =>
      expect(container.querySelector('.pe-notice')?.textContent).toMatch(
        /9000 × 7000.*4096 × 3186/,
      ),
    )
    // Save never hands back the untouched original as if nothing changed
    const saved = await handle.save()
    expect(saved.bytes).not.toBe(context.file!.bytes)
    handle.dispose()
  })

  it('a picture scaled down on opening asks where its first Save goes', async () => {
    stubBrowser()
    stubDecoder(9000, 7000)
    const context = contextFor('huge.jpg', JPEG, 'image/jpeg')
    const handle = await mountEditor(document.createElement('div'), context)
    expect(context.onSaveAsFirst).toHaveBeenCalledTimes(1)
    handle.dispose()
  })

  it('a scaled-down picture in a linked tab still saves back into its host', async () => {
    stubBrowser()
    stubDecoder(9000, 7000)
    const context = { ...contextFor('huge.jpg', JPEG, 'image/jpeg'), linked: true }
    const handle = await mountEditor(document.createElement('div'), context)
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    handle.dispose()
  })

  /** opens `bytes` with a 40 × 30 decode and gives its notice and context */
  async function opened(name: string, bytes: Uint8Array, mimeType: string, more: object = {}) {
    stubBrowser()
    stubDecoder(40, 30)
    const container = document.createElement('div')
    document.body.append(container)
    const context = { ...contextFor(name, bytes, mimeType), ...more }
    const handle = await mountEditor(container, context)
    const notice = () => container.querySelector('.pe-notice')?.textContent ?? ''
    return { handle, context, notice }
  }

  it('a file with content a save drops says so and asks where its first Save goes', async () => {
    const deep = encodePng(40, 30, new Uint8Array(4800))
    deep[24] = 16
    // interlaced: its samples are not read again
    deep[28] = 1
    const { handle, context, notice } = await opened('deep.png', deep, 'image/png')
    await vi.waitFor(() =>
      expect(notice()).toMatch(
        /does not keep .*more than 8 bits per channel\. The first save asks/,
      ),
    )
    expect(context.onSaveAsFirst).toHaveBeenCalledTimes(1)
    // not a change of the picture: an untouched Save still hands back the file itself
    expect(context.onDirty).not.toHaveBeenCalledWith(true)
    expect((await handle.save()).bytes).toBe(context.file!.bytes)
    handle.dispose()
  })

  it('a file of 16 bits a channel keeps them under an adjustment, and an edit that ends them asks where', async () => {
    const deep = writePng16(40, 30, 4)
    for (let y = 0; y < 30; y++) deep.row(new Uint16Array(160))
    const { handle, context, notice } = await opened('deep.png', deep.end(), 'image/png')
    await vi.waitFor(() => expect(notice()).toMatch(/16 bits per channel/))
    expect(notice()).not.toMatch(/does not keep/)
    // Image › Invert colors goes in as a layer
    await press('i', { ctrlKey: true })
    await vi.waitFor(() => expect(context.onDirty).toHaveBeenCalledWith(true))
    const beat = vi.spyOn(globalThis, 'setInterval')
    const onProgress = vi.fn()
    const saved = await handle.save({ onProgress })
    // the shell drops a save that says nothing for 120 s
    const alive = beat.mock.calls.find(([, ms]) => ms === 20_000)![0] as () => void
    beat.mockRestore()
    alive()
    expect(onProgress).toHaveBeenCalled()
    expect(saved.bytes[24]).toBe(16)
    // its recovery copy keeps the layers and not the 16 bits: a restored tab asks
    expect(await handle.save({ background: true })).toMatchObject({ saveAsFirst: 'opened' })
    handle.saved!(saved)
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(handle.undo!()).toBe(true))
    // a new layer of pixels
    await press('N', { ctrlKey: true, altKey: true, shiftKey: true })
    await vi.waitFor(() => expect(context.onSaveAsFirst).toHaveBeenCalledTimes(1))
    handle.dispose()
  })

  it('clipped layers take the same base alpha and mask on opening', async () => {
    const base = solid(2, 1, [10, 20, 30, 128])
    const mask = solid(4, 4, [255, 255, 255, 255])
    mask.data[8] = 0
    const bytes = writePsdUint8Array(
      {
        width: 4,
        height: 4,
        children: [
          { imageData: base, left: 1, opacity: 0.5, mask: { imageData: mask } },
          { clipping: true, imageData: solid(4, 4, [0, 0, 255, 128]) },
          { clipping: true, adjustment: { type: 'invert' } },
        ],
      },
      { noBackground: true },
    )
    const { handle, notice } = await opened('clip.psd', bytes, 'image/vnd.adobe.photoshop')
    await vi.waitFor(() =>
      expect(notice()).toContain('clipping masks (applied to pixels on opening)'),
    )
    expect((await handle.save()).bytes).toBe(bytes)
    const { layers } = decodePsd((await handle.save({ format: 'psd' })).bytes)
    expect([0, 1, 2].map((x) => at(layers[1]!.pixels, x, 0)[3])).toEqual([0, 32, 0])
    expect(at(layers[2]!.mask!.pixels, 1, 0)[0]).toBe(64)
    handle.dispose()
  })

  it('a PSD says what it keeps though the picture shows without it, and saves in place', async () => {
    const pixels = { width: 40, height: 30, data: new Uint8ClampedArray(4800).fill(9) }
    const layer = { name: 'a', visible: true, opacity: 1, pixels, psdKept: { fillOpacity: 0.4 } }
    const rect = { top: 0, left: 0, bottom: 30, right: 20 }
    const board = { ...layer, id: 1, kind: 'group' as const, psdKept: { artboard: { rect } } }
    const psd = encodePsd([board, { ...layer, parent: 1 }], 40, 30, pixels)
    const { handle, context, notice } = await opened('a.psd', psd, 'image/vnd.adobe.photoshop')
    await vi.waitFor(() =>
      expect(notice()).toBe(
        'The picture shows without this, but saving as PSD keeps it: artboards and Fill opacity. ' +
          'Cropping, turning, flipping or resizing the image removes the artboards.',
      ),
    )
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a linked tab says what a save drops and saves back into its host', async () => {
    const deep = encodePng(40, 30, new Uint8Array(4800))
    deep[24] = 16
    // interlaced: its samples are not read again
    deep[28] = 1
    const { handle, context, notice } = await opened('deep.png', deep, 'image/png', {
      linked: true,
    })
    await vi.waitFor(() => expect(notice()).toMatch(/more than 8 bits/))
    expect(notice()).not.toMatch(/first save asks/)
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('every Save of the tab carries what the opened file held, not what the last Save wrote', async () => {
    const photo = jpegFile({ exif: exifBlock() })
    const { handle } = await opened('photo.jpg', photo, 'image/jpeg')
    OffscreenCanvas.prototype.convertToBlob = async () =>
      new Blob([encodePng(1, 1, new Uint8Array(4)).slice()], { type: 'image/png' })
    // a BMP has no room for the EXIF
    const bmp = await handle.save({ format: 'bmp' })
    handle.saved!(bmp)
    // an AI's save, which opens no options card
    const png = await handle.save({ format: 'png', agent: true })
    expect(Buffer.from(bmp.bytes).includes('Kamera')).toBe(false)
    expect(Buffer.from(png.bytes).includes('Kamera')).toBe(true)
    handle.dispose()
  })

  it('a lossless WebP saves lossless, a lossy one as the canvas writes it', async () => {
    const pixels = { width: 40, height: 30, data: new Uint8ClampedArray(4800).fill(9) }
    const lossless = webpLossless(pixels)
    const lossy = lossless.slice()
    lossy.set(ascii('VP8 '), 12)
    for (const [bytes, chunk] of [
      [lossless, 'VP8L'],
      [lossy, undefined],
    ] as const) {
      const { handle, context } = await opened('logo.webp', bytes, 'image/webp')
      // a new layer, once the editor hears the keys
      await vi.waitFor(async () => {
        await press('N', { ctrlKey: true, altKey: true, shiftKey: true })
        expect(context.onDirty).toHaveBeenCalledWith(true)
      }, 15_000)
      const saved = (await handle.save()).bytes
      expect(saved).not.toBe(bytes)
      expect(webpChunks(saved)?.list[0]?.type).toBe(chunk)
      handle.dispose()
      document.body.innerHTML = ''
    }
  })

  it('a photo with an HDR gain map says so and saves in place, a motion photo asks', async () => {
    const hdr = await opened('a.jpg', jpegFile({ xmp: '<a hdrgm:Version="1.0"/>' }), 'image/jpeg')
    await vi.waitFor(() => expect(hdr.notice()).toMatch(/gain map/))
    expect(hdr.context.onSaveAsFirst).not.toHaveBeenCalled()
    hdr.handle.dispose()
    const motion = await opened(
      'b.jpg',
      jpegFile({ xmp: '<a GCamera:MotionPhoto="1"/>' }),
      'image/jpeg',
    )
    await vi.waitFor(() => expect(motion.notice()).toMatch(/motion photo.*first save asks/))
    expect(motion.context.onSaveAsFirst).toHaveBeenCalledTimes(1)
    motion.handle.dispose()
  })

  it('a wide-gamut photo says its colours are converted and saves in place', async () => {
    const photo = jpegFile({ icc: icc('p3') })
    const { handle, context, notice } = await opened('photo.jpg', photo, 'image/jpeg')
    await vi.waitFor(() => expect(notice()).toMatch(/converted to sRGB/))
    expect(notice()).not.toMatch(/does not keep/)
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('an image within 4096 px opens as it is, saved and silent', async () => {
    stubBrowser()
    stubDecoder(4000, 3000)
    const container = document.createElement('div')
    document.body.append(container)
    const context = contextFor('photo.jpg', JPEG, 'image/jpeg')
    const handle = await mountEditor(container, context)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(context.onDirty).not.toHaveBeenCalledWith(true)
    expect(container.querySelector('.pe-notice')?.textContent ?? '').toBe('')
    expect((await handle.save()).bytes).toBe(context.file!.bytes)
    expect(context.onSaveAsFirst).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a file that is not an image fails with the translated cannot-open message', async () => {
    stubBrowser()
    vi.stubGlobal('createImageBitmap', async () => {
      throw new DOMException('The source image cannot be decoded.', 'InvalidStateError')
    })
    vi.stubGlobal(
      'Image',
      class {
        src = ''
        decode() {
          return Promise.reject(
            new DOMException('The source image cannot be decoded.', 'EncodingError'),
          )
        }
      },
    )
    const context = contextFor(
      'notimage.png',
      new Uint8Array(ascii('just some words')),
      'image/png',
    )
    const error = await mountEditor(document.createElement('div'), context).then(
      () => undefined,
      (e: unknown) => e as Error,
    )
    expect(error?.message).toBe('This image cannot be opened here.')
  })

  it('a PNG cut short opens and says the file is damaged', async () => {
    stubBrowser()
    stubDecoder(40, 30)
    const container = document.createElement('div')
    document.body.append(container)
    // a signature and the start of an IHDR chunk, no IEND
    const cut = new Uint8Array([
      ...PNG_HEAD,
      0,
      0,
      0,
      13,
      ...ascii('IHDR'),
      0,
      0,
      0,
      40,
      0,
      0,
      0,
      30,
    ])
    const handle = await mountEditor(container, contextFor('cut.png', cut, 'image/png'))
    await vi.waitFor(() =>
      expect(container.querySelector('.pe-notice')?.textContent).toMatch(/damaged/),
    )
    handle.dispose()
  })

  it('a whole JPEG opens without a damage notice', async () => {
    stubBrowser()
    stubDecoder(40, 30)
    const container = document.createElement('div')
    document.body.append(container)
    const handle = await mountEditor(container, contextFor('whole.jpg', JPEG, 'image/jpeg'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    // a picture this small opens in Pixel art mode, which says so; nothing says damaged
    expect(container.querySelector('.pe-notice')?.textContent ?? '').not.toMatch(/damaged/)
    handle.dispose()
  })
})

// last: it loads the editor's modules again, as a Chromium engine's limits are read on load
describe('opening in a Chromium engine', () => {
  it('a decode canvas the browser cannot give opens at 4096 px, says so and asks where to save', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgentData: { brands: [{ brand: 'Chromium' }] } })
    vi.resetModules()
    const { mountEditor: mount } = await import('../src/shell.svelte')
    stubBrowser()
    stubDecoder(6000, 4000, 4096 * 4096)
    const container = document.createElement('div')
    document.body.append(container)
    const context = contextFor('big.jpg', JPEG, 'image/jpeg')
    const handle = await mount(container, context)
    await vi.waitFor(() =>
      expect(container.querySelector('.pe-notice')?.textContent).toMatch(
        /6000 × 4000.*4096 × 2731/,
      ),
    )
    expect(context.onSaveAsFirst).toHaveBeenCalledTimes(1)
    handle.dispose()
  })
})
