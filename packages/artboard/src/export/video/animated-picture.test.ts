// SPDX-License-Identifier: Apache-2.0
// Animated pictures in the video export (docs/spec/editors/design-styles.md, Pixel-art
// pictures): an APNG, GIF or animated WebP is a layer of its own whose frames the image
// editor's decoder reads (the `imageEditor` capability, a fake here), played on its clock.
import { beforeEach, describe, expect, it } from 'vitest'
import { registerArtboardCapabilities, type PictureFrames } from '../../host/capabilities'
import type { ArtboardDocument, CanvasElement, ImageElement, Page } from '../../types'
import { createDocument, createImage, createPage, createShape } from '../../utils/factory'
import { svgDataUrl } from '../../media/artwork'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { openArtwork } from './layers'
import { animatedPictures, pictureClock } from './animated-picture'

const APNG = 'data:image/png;base64,QVBORw=='
const GIF = 'https://tmpl0.gladoffice.com/pictures/walk.gif'
const JPEG = 'data:image/jpeg;base64,/9j/'
const SVG = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')

const pixels = { width: 2, height: 2, data: new Uint8ClampedArray(16) }
const frames = (plays: number): PictureFrames => ({
  plays,
  frames: [
    { pixels, delay: 100 },
    { pixels, delay: 300 },
  ],
})

let asked: string[] = []
const register = (plays = 0) =>
  registerArtboardCapabilities({
    imageEditor: async () =>
      ({
        pictureFrames: async (src: string) => {
          asked.push(src)
          return src === APNG || src === GIF ? frames(plays) : null
        },
      }) as never,
  })

const picture = (id: string, src: string, over: Partial<ImageElement> = {}) =>
  createImage({ id, src, x: 0, y: 0, width: 320, height: 180, naturalAspect: 16 / 9, ...over })

function pageOf(elements: CanvasElement[]): { doc: ArtboardDocument; page: Page } {
  const page: Page = { ...createPage(), elements: [createShape(), ...elements], advanceAfter: 2000 }
  return { doc: { ...createDocument({ width: 640, height: 360 }), pages: [page] }, page }
}

const metaOf = (doc: ArtboardDocument, animated: ReadonlySet<string>) => {
  const p = planVideo(doc, { pages: [0], perPage: 2000 }).pages[0]!
  return splitLayers(doc.pages[0]!, 640, 360, p.timeline, p.clicks, false, true, true, [], animated)
    .meta
}

beforeEach(() => {
  asked = []
  register()
})

describe('animated pictures in the video export', () => {
  it('an APNG, GIF or animated WebP picture plays in the video export', async () => {
    const { doc, page } = pageOf([
      picture('a', APNG, { pixelated: true }),
      picture('b', GIF),
      picture('c', JPEG),
      picture('d', SVG),
    ])
    const found = await animatedPictures(page)
    // a JPEG or an SVG is never handed to the decoder
    expect(asked).toEqual([APNG, GIF])
    expect([...found.keys()]).toEqual(['a', 'b'])

    // each a layer of its own on its clock; a pixel sprite's layer drawn without smoothing
    const meta = metaOf(doc, new Set(found.keys()))
    expect(meta.layers.filter((l) => l.media)).toEqual([
      expect.objectContaining({ media: 'a', clock: 0, artwork: true, pixelated: true }),
      expect.objectContaining({ media: 'b', clock: 0, artwork: true }),
    ])

    // its clip: one pass of its frames, looping forever
    const clips = await openArtwork(page, meta, 2, found)
    expect(
      clips.map((c) => ({ id: c.clip.id, artwork: c.clip.artwork, loop: c.clip.loop })),
    ).toEqual([
      { id: 'a', artwork: { duration: 400 }, loop: true },
      { id: 'b', artwork: { duration: 400 }, loop: true },
    ])
    expect(clips[0]!.size).toEqual({ width: 640, height: 360 })
  })

  it('an animated picture shows each frame for its delay and holds the last after its plays', () => {
    const forever = pictureClock(frames(0))
    expect([0, 99, 100, 399, 400, 550].map(forever.frameAt)).toEqual([0, 0, 1, 1, 0, 1])
    expect(forever).toMatchObject({ duration: 400, loop: true })
    const twice = pictureClock(frames(2))
    expect(twice).toMatchObject({ duration: 800, loop: false })
    expect([450, 550, 799, 800, 5000].map(twice.frameAt)).toEqual([0, 1, 1, 1, 1])
  })

  it('a picture the decoder cannot read, or without the image editor, stays still', async () => {
    const { page } = pageOf([picture('a', APNG)])
    registerArtboardCapabilities({
      imageEditor: async () =>
        ({ pictureFrames: async () => Promise.reject(new Error('bad')) }) as never,
    })
    expect((await animatedPictures(page)).size).toBe(0)
    // a see-through, bordered or shadowed picture, or one in a see-through group, keeps its
    // still capture (its frames would carry none of these)
    const group: CanvasElement = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      opacity: 0.5,
      children: [picture('d', APNG)],
    }
    const kept = pageOf([
      picture('a', APNG, { opacity: 0.5 }),
      picture('b', APNG, { borderWidth: 2, borderColor: '#000000' }),
      picture('c', APNG, { shadow: { x: 2, y: 2, blur: 4, color: '#000000' } as never }),
      group,
    ])
    const ids = new Set(['a', 'b', 'c', 'd'])
    expect(metaOf(kept.doc, ids).layers.some((l) => l.artwork)).toBe(false)
    const huge = { width: 4096, height: 4096, data: { length: 4096 * 4096 * 4 } }
    registerArtboardCapabilities({
      imageEditor: async () =>
        ({
          pictureFrames: async () => ({
            plays: 0,
            frames: Array.from({ length: 5 }, () => ({ pixels: huge, delay: 100 })),
          }),
        }) as never,
    })
    expect((await animatedPictures(page)).size).toBe(0)
    registerArtboardCapabilities({ imageEditor: () => Promise.reject(new Error('not registered')) })
    expect((await animatedPictures(page)).size).toBe(0)
  })
})
