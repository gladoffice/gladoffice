// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// All pages as one ZIP (docs/spec/conversions.md, 7. Slides and Design); SVG artwork placed
// as a picture (docs/spec/svg-editor.md, Artwork in Design and Video, Placing).
import type { Platform } from '@gladoffice/platform'
import { unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import type { ImageElement } from '../types'
import { svgArtworkOf } from '../media/artwork'
import { pictureName } from '@gladoffice/platform/export-settings'
import { importImageFile, importLottieFile, zipPictures } from './images'
import { clearToast, lastToast } from '../../dev/src/toasts'

describe('a WebP scaled down on the way in', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  /** the type it is kept as, in a browser that writes WebP or not, with this alpha in one pixel */
  async function keptAs(writesWebp: boolean, alpha: number) {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4096, height: 2048, close() {} }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage() {},
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255, 9, 9, 9, alpha]) }),
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      (type) => `data:${type === 'image/webp' && !writesWebp ? 'image/png' : type};base64,`,
    )
    const { src } = await importImageFile(new Blob(['x'], { type: 'image/webp' }))
    return src.slice('data:'.length, src.indexOf(';'))
  }

  it('stays a WebP', async () => expect(await keptAs(true, 0)).toBe('image/webp'))
  it('is a JPEG without transparency where the browser writes no WebP', async () =>
    expect(await keptAs(false, 255)).toBe('image/jpeg'))
  it('is a PNG with transparency where the browser writes no WebP', async () =>
    expect(await keptAs(false, 254)).toBe('image/png'))
})

describe('PNG and JPG export of several pages', () => {
  it('several pages export as one ZIP of numbered pictures', async () => {
    const pictures = [1, 2, 3].map(
      (n) => new Blob([new Uint8Array([n, n, n])], { type: 'image/png' }),
    )
    const zip = await zipPictures('Deck', 'png', pictures)
    expect(zip.type).toBe('application/zip')
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['Deck-01.png', 'Deck-02.png', 'Deck-03.png'])
    expect([...files['Deck-02.png']!]).toEqual([2, 2, 2])
  })

  it('numbers keep their order past 99 pages', () => {
    expect(pictureName('A', 'jpg', 0, 9)).toBe('A-01.jpg')
    expect(pictureName('A', 'jpg', 4, 120)).toBe('A-005.jpg')
  })
})

const bytesOf = (src: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(src.split(',')[1]!), (c) => c.charCodeAt(0)))

describe('SVG pictures', () => {
  it('an svg file becomes a picture with its own bytes and aspect', async () => {
    const svg =
      '<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100" width="30" height="30"><metadata>kept</metadata><text>héllo</text></svg>'
    const placed = await importImageFile(new File([svg], 'logo.svg', { type: 'image/svg+xml' }))
    expect(placed.src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(bytesOf(placed.src)).toBe(svg)
    expect(placed.aspect).toBe(3)

    // without a type, known by its name; without a viewBox, width and height
    const sized = await importImageFile(
      new File(['<svg xmlns="http://www.w3.org/2000/svg" width="40px" height="20"/>'], 'a.SVG'),
    )
    expect(sized.src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(sized.aspect).toBe(2)
    // nothing to measure: square
    const bare = await importImageFile(
      new File(['<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>'], 'b.svg'),
    )
    expect(bare.aspect).toBe(1)
  })

  it('an svg that cannot be read is rejected', async () => {
    await expect(
      importImageFile(new File(['<svg><g></svg>'], 'broken.svg', { type: 'image/svg+xml' })),
    ).rejects.toThrow()
    await expect(
      importImageFile(new File(['<html></html>'], 'page.svg', { type: 'image/svg+xml' })),
    ).rejects.toThrow()
  })
})

/** a red square fading out over a second, as a Lottie file */
const LOTTIE = {
  v: '5.7.0',
  fr: 30,
  ip: 0,
  op: 30,
  w: 200,
  h: 100,
  layers: [
    {
      ty: 4,
      ind: 1,
      ip: 0,
      op: 30,
      st: 0,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [100], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } },
            { t: 30, s: [0] },
          ],
        },
        p: { a: 0, k: [100, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
        r: { a: 0, k: 0 },
      },
      shapes: [
        { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [50, 50] }, r: { a: 0, k: 0 } },
        { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
      ],
    },
  ],
}
const lottieFile = () =>
  new File([JSON.stringify(LOTTIE)], 'fade.json', { type: 'application/json' })

describe('Lottie', () => {
  it('a Lottie file dropped on the canvas becomes an animated svg picture', async () => {
    const placed = await importLottieFile(lottieFile())
    expect(placed).not.toBeNull()
    expect(placed!.aspect).toBe(2)
    expect(svgArtworkOf(placed!.src)).toEqual({ animated: true, sampled: true })
    // any other .json is no picture: it goes on to the window
    expect(await importLottieFile(new File(['{"name":"x"}'], 'package.json'))).toBeNull()
    expect(await importLottieFile(new File(['not json'], 'a.json'))).toBeNull()
  })
})

describe('SVG pictures on the canvas', () => {
  beforeAll(() => {
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
    })
    for (const name of ['IntersectionObserver', 'ResizeObserver'] as const)
      globalThis[name] = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as never
    Element.prototype.scrollIntoView = () => {}
    Element.prototype.scrollTo = () => {}
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as never
  })

  let dispose: (() => void) | undefined
  afterEach(() => {
    dispose?.()
    dispose = undefined
    clearToast()
    document.body.replaceChildren()
  })

  async function open() {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      platform: {
        settings: { get: async (_: string, fallback: unknown) => fallback, set: async () => {} },
      },
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
    } as unknown as ArtboardEditorContext & { platform: Platform })
    dispose = () => handle.dispose()
    flushSync()
    return host.querySelector<HTMLElement>('.artboard-viewport')!
  }

  /** jsdom has no DragEvent nor DataTransfer: a drop carrying `files` */
  const drop = (target: HTMLElement, files: File[]) => {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.assign(event, {
      clientX: 10,
      clientY: 10,
      dataTransfer: { files, types: ['Files'], getData: () => '' },
    })
    target.dispatchEvent(event)
  }
  const paste = (files: File[]) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(event, {
      clipboardData: {
        types: ['Files'],
        getData: () => '',
        items: files.map((file) => ({ getAsFile: () => file })),
      },
    })
    document.dispatchEvent(event)
  }
  const pictures = () =>
    editor.doc.pages[editor.pageIndex]!.elements.filter(
      (el): el is ImageElement => el.type === 'image',
    )
  const broken = () => new File(['<svg><g></svg>'], 'broken.svg', { type: 'image/svg+xml' })
  const good = () =>
    new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'], 'good.svg', {
      type: 'image/svg+xml',
    })

  it('an svg that cannot be read shows the could-not-import toast on drop and paste', async () => {
    const viewport = await open()
    drop(viewport, [broken()])
    await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not import broken.svg'))
    expect(pictures()).toHaveLength(0)

    clearToast()
    paste([broken()])
    await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not import broken.svg'))
    expect(pictures()).toHaveLength(0)

    // a readable one goes in, on both paths
    drop(viewport, [good()])
    await vi.waitFor(() => expect(pictures()).toHaveLength(1))
    paste([good()])
    await vi.waitFor(() => expect(pictures()).toHaveLength(2))
    expect(pictures().every((el) => el.src.startsWith('data:image/svg+xml;base64,'))).toBe(true)
    expect(pictures()[0]!.naturalAspect).toBe(2)

    // a Lottie animation dropped goes in as an animated SVG picture of the SVG editor
    drop(viewport, [lottieFile()])
    await vi.waitFor(() => expect(pictures()).toHaveLength(3))
    expect(svgArtworkOf(pictures()[2]!.src)).toEqual({ animated: true, sampled: true })
  })
})
