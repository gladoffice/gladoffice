// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A living picture in a PowerPoint export (docs/spec/living-photo.md, 5): a looping clip that
// starts with its slide, or the photo where no clip can stand for it.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { importPptx, savePptxOnto } from '@gladoffice/pptx-artboard'
import { toBase64 } from '@gladoffice/platform/base64'
import { effectsOf } from '../animation/effects'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  ImageElement,
  MediaElement,
} from '../types'
import { createDocument, createGroup, createImage, createShape } from '../utils/factory'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))
const video = vi.hoisted(() => ({
  ext: 'mp4',
  notes: [] as string[],
  made: 0,
  none: false,
  size: 0 as number | 'page',
}))
const drawn = vi.hoisted(() => ({ alpha: 255, pages: [] as { elements: unknown[] }[] }))
vi.mock('./video', () => ({
  exportVideo: async (_: unknown, o: { resolution: number | 'page' }) => {
    video.made++
    video.size = o.resolution
    return { blob: new Blob(['clip'], { type: 'video/mp4' }), ext: video.ext, notes: video.notes }
  },
}))
vi.mock('./video/encoder', () => ({
  browserEncoders: async () => ({}),
  noH264Encoder: async () => video.none,
}))
vi.mock(import('../utils/picture-pixels'), async (original) => ({
  ...(await original()),
  picturePixels: async () => ({
    w: 1,
    h: 1,
    data: Uint8ClampedArray.of(0, 0, 0, drawn.alpha),
  }),
}))
vi.mock(import('./rasterize'), async (original) => ({
  ...(await original()),
  rasterizePage: async (page) => {
    drawn.pages.push(page)
    return new Blob(['still'], { type: 'image/jpeg' })
  },
}))
vi.mock(import('./filter-bake'), async (original) => ({
  ...(await original()),
  bakeFilterInBrowser: async () => BAKED,
}))
const BAKED = vi.hoisted(
  () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
)

// jsdom's Uint8Array is not the one Node's TextEncoder makes, and JSZip refuses the latter
class OwnTextEncoder extends TextEncoder {
  override encode(text?: string) {
    return Uint8Array.from(super.encode(text))
  }
}
vi.stubGlobal('TextEncoder', OwnTextEncoder)

const { withLivingVideos } = await import('./living-pptx')
const { livingInFile } = await import('./living-mark')
const { stringsOf } = await import('./picture-metadata')
const { deckToSave, toPptx } = await import('./pptx-file')

const PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
let seed = 0
function deck(over: Partial<ImageElement> = {}): ArtboardDocument {
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements = [
    createImage({
      id: 'p',
      src: PHOTO,
      alt: 'Waves at dusk',
      radius: 0,
      // a seed of its own: clips are kept between exports
      living: { v: 1, seed: ++seed, layers: [{ kind: 'glow', amount: 1 }] },
      animation: { effect: 'living-photo', trigger: 'loop', duration: 15000, delay: 0, order: 0 },
      ...over,
    }),
  ]
  return doc
}
const first = (doc: ArtboardDocument) => doc.pages[0]!.elements[0]!

beforeEach(() => {
  Object.assign(video, { ext: 'mp4', notes: [], made: 0, none: false })
  Object.assign(drawn, { alpha: 255, pages: [] })
})

describe('living pictures in PowerPoint', () => {
  it('a living picture is a looping clip that starts with the slide', async () => {
    const doc = deck()
    const clip = first(await withLivingVideos(doc)) as MediaElement
    expect(clip).toMatchObject({ type: 'media', kind: 'video', loop: true, mimeType: 'video/mp4' })
    expect(clip.poster).toBe('data:image/jpeg;base64,c3RpbGw=')
    expect(clip.animation).toMatchObject({ effect: 'play', trigger: 'auto' })
    // the document stays as it is, and a second export encodes nothing
    expect(first(doc).type).toBe('image')
    await withLivingVideos(doc)
    expect(video.made).toBe(1)
  })

  it('its poster is drawn as the picture shows: flipped, filtered and bordered', async () => {
    const filters = { ...createImage({}).filters, grayscale: 100 }
    const look = { flipH: true, filters, borderWidth: 6, borderColor: '#ff0000' }
    await withLivingVideos(deck(look))
    expect(drawn.pages).toHaveLength(1)
    expect(drawn.pages[0]!.elements[0]).toMatchObject({ id: 'p', x: 0, y: 0, ...look })
  })

  it('a see-through photo stays a photo', async () => {
    drawn.alpha = 254
    expect(first(await withLivingVideos(deck())).type).toBe('image')
    expect(video.made).toBe(0)
  })

  it('in a group that is turned, faded or cut the photo stays; in a plain one it plays', async () => {
    const grouped = (over: object) => {
      const doc = deck()
      const group = createGroup({ children: doc.pages[0]!.elements })
      doc.pages[0]!.elements = [Object.assign(group, over)]
      return doc
    }
    for (const over of [
      { rotation: 20 },
      { opacity: 0.4 },
      { clipShape: { circle: [0.5, 0.5, 0.5] } },
    ]) {
      const group = first(await withLivingVideos(grouped(over)))
      expect(group.type === 'group' && group.children[0]!.type).toBe('image')
    }
    expect(video.made).toBe(0)
    const out = first(await withLivingVideos(grouped({})))
    expect(out.type === 'group' && out.children[0]!.type).toBe('media')
  })

  it('a panorama is at most 1920 px long, and a decorative picture stays marked so', async () => {
    const clip = first(await withLivingVideos(deck({ width: 900, height: 100, alt: '' })))
    expect((clip as { alt?: string }).alt).toBe('')
    expect(video.size).toBeCloseTo(1920 / 9)
  })

  it('the file plays it by itself, over and over, with its alternative text', async () => {
    const { bytes, effects } = await toPptx(deck())
    const parts = unzipSync(bytes)
    const slide = strFromU8(parts['ppt/slides/slide1.xml']!)
    expect(Object.keys(parts).some((path) => /^ppt\/media\/.*\.mp4$/.test(path))).toBe(true)
    expect(slide).toContain('repeatCount="indefinite"')
    expect(slide).toContain('playFrom(0.0)')
    expect(slide).toContain('descr="Waves at dusk"')
    expect(slide).toContain('<glad:living ')
    expect(effects).not.toContain('living-photo')
  })

  it('a picture a clip cannot stand for, or a browser without MP4, keeps the photo', async () => {
    const written = async (over = {}) => first(await withLivingVideos(deck(over))).type
    for (const over of [{ rotation: 10 }, { radius: 12 }, { opacity: 0.5 }])
      expect(await written(over)).toBe('image')
    video.none = true
    expect(await written()).toBe('image')
    expect(video.made).toBe(0)
    video.none = false
    video.ext = 'webm'
    expect(await written()).toBe('image')
    Object.assign(video, { ext: 'mp4', notes: ['living-still'] })
    expect(await written()).toBe('image')
  })
})

describe('a PowerPoint file with living pictures, opened, changed and saved', () => {
  const MASKS =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNIkZMDAAGKAKGqPKzXAAAAAElFTkSuQmCC'

  /** the deck's file, opened, saved as the editor saves what `change` leaves, and opened again */
  async function saved(source: ArtboardDocument, change: (els: CanvasElement[]) => void) {
    const { bytes } = await toPptx(source)
    const opened = await importPptx(bytes)
    const now = structuredClone(opened.doc)
    change(now.pages[0]!.elements)
    video.made = 0
    const snapshot = livingInFile(opened.doc, opened.source.living ?? {})
    const deck = await deckToSave(now, stringsOf(opened.doc), snapshot)
    const base = { bytes, source: opened.source, snapshot }
    const parts = unzipSync((await savePptxOnto(deck, base)).bytes)
    const media = Object.values(parts).map((part) => toBase64(part))
    return {
      el: first((await importPptx(zipSync(parts))).doc),
      /** whether the file has this data URL's bytes */
      has: (src: string) => media.includes(src.split(',')[1]!),
      videos: Object.keys(parts).filter((path) => path.endsWith('.mp4')).length,
      made: video.made,
    }
  }
  const setStep = (el: CanvasElement, over: Partial<ElementAnimation>) =>
    effectsOf(el).forEach((a) => a.effect === 'living-photo' && Object.assign(a, over))
  const filters = { ...createImage({}).filters, brightness: 145 }

  it('grouped with a shape, the picture keeps its clip, photo and masks', async () => {
    const living = {
      v: 1 as const,
      seed: 7,
      layers: [{ kind: 'glow' as const, amount: 1 }],
      masks: MASKS,
    }
    const out = await saved(deck({ living }), (els) => {
      const children = [els[0]!, createShape({ id: 's' })]
      els[0] = createGroup({ id: 'g', width: 960, height: 540, children })
    })
    expect(out).toMatchObject({ made: 0, videos: 1 })
    expect(out.has(PHOTO)).toBe(true)
    expect(out.has(MASKS)).toBe(true)
    // a new group with a clip is written as its children (docs/spec/pptx-mapping.md)
    expect(out.el).toMatchObject({ type: 'image', living })
  })

  it('with a filter it keeps its clip and its own photo when something else changes', async () => {
    const out = await saved(deck({ filters }), (els) => void els.push(createShape({ id: 's' })))
    expect(out).toMatchObject({ made: 0, videos: 1 })
    expect(out.has(PHOTO)).toBe(true)
    expect(out.el).toMatchObject({ type: 'image', src: PHOTO, filters: { brightness: 145 } })
  })

  it('a photo has its new loop length in the file', async () => {
    const out = await saved(deck({ radius: 12 }), (els) => setStep(els[0]!, { duration: 12_000 }))
    expect(out.videos).toBe(0)
    expect(effectsOf(out.el)).toMatchObject([{ effect: 'living-photo', duration: 12_000 }])
  })

  it('a clip with a new delay or resting frame is made anew', async () => {
    const step = { delay: 500, params: { still: 0.25 } }
    const out = await saved(deck(), (els) => setStep(els[0]!, step))
    expect(out).toMatchObject({ made: 1, videos: 1 })
    expect(effectsOf(out.el)).toMatchObject([step])
  })

  it('the default motion opens living again, and a picture without motion gets none', async () => {
    const preset = await saved(deck({ living: undefined }), () => undefined)
    expect(preset.el.type).toBe('image')
    expect(effectsOf(preset.el)).toMatchObject([{ effect: 'living-photo', duration: 15_000 }])
    const still = await saved(deck({ animation: undefined }), () => undefined)
    expect(still.el.type).toBe('image')
    expect(effectsOf(still.el)).toEqual([])
  })

  it('where no clip can be made again, the file keeps the one it has, with the new settings', async () => {
    const out = await saved(deck({ filters }), (els) => {
      video.none = true
      setStep(els[0]!, { duration: 9000 })
    })
    expect(out.videos).toBe(1)
    expect(out.has(PHOTO)).toBe(true)
    expect(out.el).toMatchObject({ type: 'image', src: PHOTO, filters: { brightness: 145 } })
    expect(effectsOf(out.el)).toMatchObject([{ duration: 9000 }])
  })
})
