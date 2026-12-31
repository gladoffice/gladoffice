// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A living picture in a PowerPoint export (docs/spec/living-photo.md, 5): a looping clip that
// starts with its slide, or the photo where no clip can stand for it.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { ArtboardDocument, ImageElement, MediaElement } from '../types'
import { createDocument, createGroup, createImage } from '../utils/factory'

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

// jsdom's Uint8Array is not the one Node's TextEncoder makes, and JSZip refuses the latter
class OwnTextEncoder extends TextEncoder {
  override encode(text?: string) {
    return Uint8Array.from(super.encode(text))
  }
}
vi.stubGlobal('TextEncoder', OwnTextEncoder)

const { withLivingVideos } = await import('./living-pptx')
const { toPptx } = await import('./pptx-file')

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
    const doc = deck()
    expect(await withLivingVideos(doc)).toBe(doc)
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
      const doc = grouped(over)
      expect(await withLivingVideos(doc)).toBe(doc)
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
    for (const over of [{ rotation: 10 }, { radius: 12 }, { opacity: 0.5 }]) {
      const doc = deck(over)
      expect(await withLivingVideos(doc)).toBe(doc)
    }
    video.none = true
    const none = deck()
    expect(await withLivingVideos(none)).toBe(none)
    expect(video.made).toBe(0)
    video.none = false
    video.ext = 'webm'
    const webm = deck()
    expect(await withLivingVideos(webm)).toBe(webm)
    Object.assign(video, { ext: 'mp4', notes: ['living-still'] })
    const still = deck()
    expect(await withLivingVideos(still)).toBe(still)
  })
})
