// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Export dialog's formats without the dialog (docs/spec/conversions.md, 10.7): the
// workspace control's `exportAs` runs the dialog's own export functions with the given settings.
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from './mount'
import { overlays } from './components/overlays.svelte'
import { createDocument, createPage, createText } from './utils/factory'
import { editor } from './store/editorStore.svelte'
import { readGlad, writeGlad } from './export/glad-package'
import { exportFormats } from './export/formats'
import type { ArtboardDocument, DocKind } from './types'

const calls = vi.hoisted(() => ({
  pictures: [] as {
    format?: string
    scale?: number
    quality?: number
    number?: number
    background?: unknown
  }[],
  svg: [] as { pages: number[]; zip?: boolean }[],
  html: [] as { kind: string; format?: string }[],
  video: [] as Record<string, unknown>[],
  bundles: [] as Record<string, unknown>[],
  /** what the next video export's notice says (`exportVideo`'s notes) */
  videoNotes: [] as string[],
  /** whether this browser writes WebP frames (`canEncodeWebpFrames`) */
  webp: true,
  /** the desktop app's OpenH264 switch (docs/spec/desktop.md, OpenH264 from Cisco) */
  openH264: false,
  /** what an MP4 export writes when OpenH264 does (a real MP4); else the WebM fallback */
  mp4: null as Uint8Array | null,
}))

/** an MP4's top-level boxes when their sizes add up to the whole file, else null */
function topBoxes(bytes: Uint8Array): string[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names: string[] = []
  let at = 0
  for (; at + 8 <= bytes.length && view.getUint32(at) >= 8; at += view.getUint32(at))
    names.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)))
  return at === bytes.length ? names : null
}

vi.mock('./export/video/webp-probe', () => ({ canEncodeWebpFrames: async () => calls.webp }))
vi.mock('@gladoffice/platform/desktop-openh264', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/desktop-openh264')>()),
  openH264On: async () => calls.openH264,
}))

// drawing pages needs a browser: the pictures stand in for them
vi.mock('./export/rasterize', async (original) => ({
  ...(await original<typeof import('./export/rasterize')>()),
  pictureFonts: () => async () => ({}),
  rasterizePage: vi.fn(
    async (page: { background?: unknown }, _w: number, _h: number, opts: { format?: string }) => {
      calls.pictures.push({ ...opts, background: page.background })
      return new Blob(['picture'], { type: opts.format === 'jpeg' ? 'image/jpeg' : 'image/png' })
    },
  ),
}))
vi.mock('./export/svg', async (original) => ({
  ...(await original<typeof import('./export/svg')>()),
  exportSvg: vi.fn(
    async (
      _doc: unknown,
      pages: number[],
      opts: { zip?: boolean; onMissingFonts?: (f: string[]) => void },
    ) => {
      calls.svg.push({ pages, zip: opts.zip })
      opts.onMissingFonts?.(['Lora'])
      return new Blob(['zip'], { type: 'application/zip' })
    },
  ),
}))
vi.mock('./export/html/bundle', async (original) => ({
  ...(await original<typeof import('./export/html/bundle')>()),
  exportHtml: vi.fn(async (_doc: unknown, kind: string, opts: { format?: string }) => {
    calls.html.push({ kind, format: opts.format })
    return new Blob(['<!doctype html>'], { type: 'text/html' })
  }),
  htmlFolder: vi.fn(
    async (
      _doc: ArtboardDocument,
      kind: DocKind,
      opts: Parameters<typeof import('./export/html/bundle').htmlFolder>[2],
    ) => {
      calls.bundles.push({ id: 'astro', kind, uiLang: opts?.uiLang })
      opts?.onMissingFonts?.(['Lora'])
      return new Map([
        [
          'index.html',
          '<!doctype html><html><head><title>Studio</title></head><body>Home</body></html>',
        ],
      ])
    },
  ),
}))
vi.mock('./export/video', () => ({
  exportVideo: vi.fn(
    async (
      _doc: unknown,
      opts: { format: string },
      hooks: { onProgress: (d: number, t: number, r: boolean) => void },
    ) => {
      calls.video.push(opts)
      hooks.onProgress(1, 2, false)
      hooks.onProgress(2, 2, false)
      if (opts.format === 'mp4' && calls.mp4)
        return {
          blob: new Blob([calls.mp4 as BlobPart], { type: 'video/mp4' }),
          ext: 'mp4',
          notes: ['openh264'],
          simplified: [],
          skipped: [],
        }
      // a browser that writes only WebM falls back to it
      const ext = opts.format === 'mp4' ? 'webm' : opts.format === 'apng' ? 'png' : opts.format
      const type = { gif: 'image/gif', png: 'image/apng', webp: 'image/webp' }[ext] ?? 'video/webm'
      return {
        blob: new Blob(['v'], { type }),
        ext,
        notes: calls.videoNotes,
        simplified: [],
        skipped: [],
      }
    },
  ),
}))
vi.mock('./export/hyperframes', () => ({
  exportHyperFrames: vi.fn(async (_doc: unknown, opts: { uiLang: string }) => {
    calls.bundles.push({ id: 'hyperframes', ...opts })
    return {
      blob: new Blob(['zip'], { type: 'application/zip' }),
      missingFonts: ['Lora'],
      lossy: [{ name: 'Title' }, { name: 'Title' }],
    }
  }),
}))
vi.mock('./export/remotion', () => ({
  exportRemotion: vi.fn(async () => {
    calls.bundles.push({ id: 'remotion' })
    return {
      blob: new Blob(['zip'], { type: 'application/zip' }),
      missingFonts: [],
      leftOut: [{ name: 'Logo' }],
    }
  }),
}))
vi.mock('./fonts/loader', async (original) => ({
  ...(await original<typeof import('./fonts/loader')>()),
  retryDocumentFonts: vi.fn(async () => []),
  fontsSettled: vi.fn(async () => undefined),
}))

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  calls.pictures.length = calls.svg.length = calls.html.length = calls.video.length = 0
  calls.bundles.length = 0
})

function context(over: Partial<ArtboardEditorContext> = {}) {
  const platform = {
    settings: { get: async <T>(_key: string, fallback: T) => fallback, set: async () => {} },
  } as unknown as Platform
  return {
    platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...over,
  } satisfies ArtboardEditorContext
}

const container = () => document.body.appendChild(document.createElement('div'))

/** a three-page deck of 1920 × 1080, opened from PowerPoint when `pptx` */
async function deck(pptx = false) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.name = 'Talk'
  doc.pages.push(createPage('#ffffff'), createPage('#000000'))
  return mountEditor(
    container(),
    context(
      pptx
        ? {
            file: {
              id: 'd',
              name: 'Talk.pptx',
              bytes: new Uint8Array([80, 75]),
              mimeType: '',
              lastModified: 1,
            },
            fromPptx: async () => ({
              doc,
              report: { compat: [], items: [] },
              loaded() {},
              save: async () => ({ bytes: new Uint8Array([1]), skipped: 0 }),
            }),
          }
        : {
            file: {
              id: 'g',
              name: 'Talk.glad',
              bytes: await writeGlad(doc),
              mimeType: '',
              lastModified: 1,
            },
          },
    ),
  )
}

const ids = (kind: Parameters<typeof exportFormats>[0], fromPptx = false) =>
  exportFormats(kind, true, fromPptx).map((f) => f.id)

describe('the Export dialog without its dialog (conversions.md 10.7)', () => {
  it('lists the dialog exports per kind', () => {
    const dialog = ['jpeg', 'svg', 'html']
    const motion = ['mp4', 'webm', 'gif', 'apng', 'webp', 'hyperframes']
    expect(ids('deck')).toEqual(['pdf', 'png', 'zip', 'handouts', 'pptx', ...dialog, ...motion])
    expect(ids('deck', true)).toEqual([
      ...['pdf', 'png', 'zip', 'handouts', 'pptx'],
      ...dialog,
      ...motion,
      'glad',
    ])
    expect(ids('design')).toEqual(['pdf', 'png', 'zip', 'pptx', 'docx', ...dialog, ...motion])
    expect(ids('video')).toEqual(['pdf', 'png', 'zip', ...dialog, ...motion, 'remotion'])
    expect(ids('site')).toEqual(['pdf', 'png', 'zip', ...dialog, 'astro'])
    expect(ids('app')).toEqual(['pdf', 'png', 'zip', ...dialog, 'astro'])
  })

  it('the artboard exports every page as JPEG in one zip without its dialog', async () => {
    const handle = await deck()
    const progress: unknown[] = []
    const file = await handle.exportAs!('jpeg', {
      onProgress: (p) => progress.push(p),
      settings: { quality: 70, scale: 3 },
    })
    expect(overlays.dialog).toBeNull()
    expect(file).toMatchObject({ name: 'Talk-jpg.zip', mimeType: 'application/zip' })
    expect(Object.keys(unzipSync(file.bytes))).toEqual([
      'Talk-01.jpg',
      'Talk-02.jpg',
      'Talk-03.jpg',
    ])
    expect(calls.pictures).toEqual(
      Array(3).fill(expect.objectContaining({ format: 'jpeg', scale: 3, quality: 0.7 })),
    )
    expect(progress).toEqual([1, 2, 3].map((done) => ({ done, total: 3 })))
    // the defaults where nothing (or nothing valid) is given: 2× at 92
    calls.pictures.length = 0
    await handle.exportAs!('jpeg', { settings: { quality: 300 } })
    expect(calls.pictures[0]).toMatchObject({ scale: 2, quality: 0.92 })
    handle.dispose()
  })

  it('the artboard exports SVG, HTML, video, GIF and a project file without its dialog', async () => {
    vi.stubGlobal('VideoEncoder', class {})
    const handle = await deck(true)
    expect(handle.exportFormats!().map((f) => f.id)).toEqual(
      expect.arrayContaining(['jpeg', 'svg', 'html', 'mp4', 'webm', 'gif', 'glad']),
    )
    // SVG: every page, in one zip, saying which fonts it could not embed
    const svg = (await handle.exportAs!('svg')) as OfficeFile & { notices?: string[] }
    expect(svg).toMatchObject({ name: 'Talk-svg.zip', mimeType: 'application/zip' })
    expect(calls.svg).toEqual([{ pages: [0, 1, 2], zip: true }])
    expect(svg.notices).toEqual([expect.stringContaining('Lora')])
    // HTML: a deck as one file, as the dialog writes it by default
    const html = await handle.exportAs!('html')
    expect(html).toMatchObject({ name: 'Talk.html', mimeType: 'text/html' })
    expect(calls.html).toEqual([{ kind: 'deck', format: 'single' }])
    // a video, named by what the browser wrote (WebM here), and its progress per frame
    const progress: unknown[] = []
    const video = await handle.exportAs!('mp4', { onProgress: (p) => progress.push(p) })
    expect(video).toMatchObject({ name: 'Talk.webm', mimeType: 'video/webm' })
    expect(progress).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ])
    expect(calls.video[0]).toMatchObject({
      format: 'mp4',
      resolution: 1080,
      fps: 30,
      quality: 'high',
      perPage: 5000,
      pages: [0, 1, 2],
    })
    expect((video as OfficeFile & { notices?: string[] }).notices).toBeUndefined()
    // the dialog's notice comes along: a fallback to WebM and Opus sound are told
    calls.videoNotes = ['fallback', 'no-h264', 'opus-sound']
    const told = (await handle.exportAs!('mp4')) as OfficeFile & { notices?: string[] }
    calls.videoNotes = []
    expect(told.notices).toEqual([
      'Exported. This browser cannot write MP4, so the video was saved as WebM.\nThe sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
    ])
    calls.video.splice(1)
    // GIF: 720 px wide at 15 fps by default, the deck's aspect kept
    const gif = await handle.exportAs!('gif')
    expect(gif).toMatchObject({ name: 'Talk.gif', mimeType: 'image/gif' })
    expect(calls.video[1]).toMatchObject({ format: 'gif', resolution: 405, fps: 15 })
    // the Project file: the deck as a .glad
    const glad = await handle.exportAs!('glad')
    expect(glad.name).toBe('Talk.glad')
    expect((await readGlad(glad.bytes)).pages).toHaveLength(3)
    handle.dispose()
  })

  it('an agent exports some pages, a transparent PNG and its own seconds per page', async () => {
    vi.stubGlobal('VideoEncoder', class {})
    const handle = await deck()
    const zip = await handle.exportAs!('zip', { settings: { pages: '2-3', transparent: true } })
    expect(Object.keys(unzipSync(zip.bytes))).toHaveLength(2)
    // pages keep their own numbers (a slide number field on page 3 still says 3)
    expect(calls.pictures.map((p) => [p.number, p.background])).toEqual([
      [2, 'transparent'],
      [3, 'transparent'],
    ])
    calls.pictures.length = 0
    await handle.exportAs!('png', { settings: { pages: '3' } })
    expect(calls.pictures).toEqual([expect.objectContaining({ number: 3, background: '#000000' })])
    await handle.exportAs!('svg', { settings: { pages: '1, 3' } })
    expect(calls.svg.at(-1)).toMatchObject({ pages: [0, 2] })
    await handle.exportAs!('mp4', { settings: { pages: '1, 3', perPage: 8 } })
    expect(calls.video[0]).toMatchObject({ perPage: 8000, pages: [0, 2] })
    await expect(handle.exportAs!('pdf', { settings: { pages: '7' } })).rejects.toThrow(
      'pages: "7" is not a page range of this document (1-3)',
    )
    await expect(handle.exportAs!('pptx', { settings: { pages: '1' } })).rejects.toThrow(
      'pages: pptx is always the whole document',
    )
    handle.dispose()
  })

  it('a headless video export uses the given resolution and frame rate', async () => {
    vi.stubGlobal('VideoEncoder', class {})
    const handle = await deck()
    await handle.exportAs!('webm', {
      settings: { resolution: 720, fps: 60, videoQuality: 'very-high' },
    })
    expect(calls.video[0]).toMatchObject({
      format: 'webm',
      resolution: 720,
      fps: 60,
      quality: 'very-high',
    })
    await handle.exportAs!('gif', { settings: { width: 360, fps: 10 } })
    expect(calls.video[1]).toMatchObject({ format: 'gif', resolution: 203, fps: 10 })
    // no WebCodecs: a clear error, and no video started
    vi.stubGlobal('VideoEncoder', undefined)
    await expect(handle.exportAs!('mp4')).rejects.toThrow('This browser cannot write video')
    expect(calls.video).toHaveLength(2)
    // the Linux desktop app with OpenH264 on: the MP4 is started without one; WebM is not
    calls.openH264 = true
    // a real, playable MP4 (3 s of H.264), as OpenH264 and Mediabunny write it
    // (from the package folder, where the tests run; jsdom's import.meta.url is no file URL)
    calls.mp4 = new Uint8Array(readFileSync('../../e2e/web/fixtures/motion/clip.mp4'))
    try {
      const mp4 = await handle.exportAs!('mp4')
      expect(calls.video[2]).toMatchObject({ format: 'mp4' })
      expect(mp4).toMatchObject({ name: 'Talk.mp4', mimeType: 'video/mp4' })
      expect(mp4.bytes).toEqual(calls.mp4)
      expect(topBoxes(mp4.bytes)).toEqual(['ftyp', 'moov', 'free', 'mdat'])
      await expect(handle.exportAs!('webm')).rejects.toThrow('This browser cannot write video')
      expect(calls.video).toHaveLength(3)
    } finally {
      calls.openH264 = false
      calls.mp4 = null
    }
    handle.dispose()
  })
  it('the artboard exports APNG, animated WebP, HyperFrames and Remotion without its dialog', async () => {
    const handle = await deck()
    // APNG and WebP: the Animated GIF's own path, its width and frame rate, never sound
    const apng = await handle.exportAs!('apng', { settings: { width: 360, fps: 10 } })
    expect(apng).toMatchObject({ name: 'Talk.png', mimeType: 'image/apng' })
    expect(calls.video[0]).toMatchObject({
      format: 'apng',
      resolution: 203,
      fps: 10,
      sound: false,
      pages: [0, 1, 2],
    })
    const webp = await handle.exportAs!('webp')
    expect(webp).toMatchObject({ name: 'Talk.webp', mimeType: 'image/webp' })
    expect(calls.video[1]).toMatchObject({ format: 'webp', resolution: 405, fps: 15, sound: false })
    // a browser that writes no WebP frames: WebP is not offered, and nothing is started
    calls.webp = false
    await expect(handle.exportAs!('webp')).rejects.toMatchObject({ code: 'unsupported' })
    expect(calls.video).toHaveLength(2)
    calls.webp = true
    // HyperFrames: the dialog's call, name and notices (fonts, motion kept at its end state)
    const frames = (await handle.exportAs!('hyperframes')) as OfficeFile & { notices?: string[] }
    expect(frames).toMatchObject({ name: 'Talk-hyperframes.zip', mimeType: 'application/zip' })
    expect(calls.bundles).toEqual([{ id: 'hyperframes', uiLang: 'en-US' }])
    expect(frames.notices).toEqual([
      expect.stringContaining('Lora'),
      'Exported. Some motion stays at its end state: Title',
    ])
    // Remotion: a Video document's only
    await expect(handle.exportAs!('remotion')).rejects.toThrow('Unknown export format: remotion')
    handle.dispose()
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    doc.name = 'Clip'
    const video = await mountEditor(
      container(),
      context({
        file: {
          id: 'v',
          name: 'Clip.glad',
          bytes: await writeGlad(doc),
          mimeType: '',
          lastModified: 1,
        },
      }),
    )
    const remotion = (await video.exportAs!('remotion')) as OfficeFile & { notices?: string[] }
    expect(remotion).toMatchObject({ name: 'Clip-remotion.zip', mimeType: 'application/zip' })
    expect(calls.bundles.at(-1)).toEqual({ id: 'remotion' })
    expect(remotion.notices).toEqual(['Exported. Some motion is left out: Logo'])
    video.dispose()
  })

  it('the artboard exports a website as an Astro project without its dialog', async () => {
    const handle = await deck()
    await expect(handle.exportAs!('astro')).rejects.toThrow('Unknown export format: astro')
    handle.dispose()

    const doc = {
      ...createDocument({ name: 'Studio', width: 1200, height: 800 }),
      kind: 'site' as const,
    }
    const site = await mountEditor(
      container(),
      context({
        file: {
          id: 's',
          name: 'Studio.glad',
          bytes: await writeGlad(doc),
          mimeType: '',
          lastModified: 1,
        },
      }),
    )
    const astro = (await site.exportAs!('astro')) as OfficeFile & { notices?: string[] }
    expect(overlays.dialog).toBeNull()
    expect(astro).toMatchObject({ name: 'Studio-astro.zip', mimeType: 'application/zip' })
    expect(Object.keys(unzipSync(astro.bytes))).toContain('src/pages/index.astro')
    expect(calls.bundles).toEqual([{ id: 'astro', kind: 'site', uiLang: 'en-US' }])
    expect(astro.notices).toEqual([expect.stringContaining('Lora')])
    await vi.dynamicImportSettled()
    site.dispose()
  })

  it("an untitled deck exports under its first slide's title, a renamed or saved one under its name", async () => {
    const handle = await mountEditor(
      container(),
      context({
        blank: { width: 1920, height: 1080, kind: 'deck', name: 'Untitled presentation' },
      }),
    )
    editor.mapDocument((doc) => {
      doc.pages[0]!.elements = [createText({ text: 'Smoke text one', fontSize: 60, role: 'title' })]
    })
    expect(await handle.exportAs!('html')).toMatchObject({ name: 'Smoke text one.html' })
    handle.rename!('Q3 plan')
    expect(await handle.exportAs!('html')).toMatchObject({ name: 'Q3 plan.html' })
    handle.saved!({ id: 'n', name: 'Final.glad', mimeType: '', lastModified: 1 } as OfficeFile)
    expect(await handle.exportAs!('html')).toMatchObject({ name: 'Final.html' })
    handle.dispose()

    // an opened file exports under its file name, then under a name the document took itself
    const opened = await deck()
    expect(await opened.exportAs!('html')).toMatchObject({ name: 'Talk.html' })
    editor.mapDocument((doc) => void (doc.name = 'Q4 plan'))
    flushSync()
    expect(await opened.exportAs!('html')).toMatchObject({ name: 'Q4 plan.html' })
    opened.dispose()
  })
})
