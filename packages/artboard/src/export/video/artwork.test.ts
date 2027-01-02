// SPDX-License-Identifier: Apache-2.0
// SVG editor artwork in the video export (docs/spec/svg-editor.md, Artwork in Design and
// Video): an animated SVG editor picture is a layer of its own drawn at its clock, another
// app's animated picture stays still with a notice, and the editor's sampler
// (`@gladoffice/svg/artwork`, a fake here: Node has no DOMParser) loads only when needed.
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  drawn: [] as (number | null)[],
  loaded: 0,
  frames: [] as number[],
}))
vi.mock('./draw', () => ({
  drawFrame: (
    _ctx: unknown,
    scene: { page: number }[],
    page: (i: number) => { clips?: Map<string, { ms: number } | null> },
  ) => {
    const frame = page(scene[0]!.page).clips?.get('a')
    state.drawn.push(frame === undefined ? -1 : frame === null ? null : frame.ms)
  },
}))
vi.mock('@gladoffice/svg/artwork', () => {
  state.loaded++
  return {
    artworkClock: (text: string) =>
      text.includes('hash="ok"')
        ? {
            duration: 1000,
            loop: true,
            frameAt: (ms: number) => {
              state.frames.push(ms)
              return '<svg width="160" height="90" viewBox="0 0 160 90"/>'
            },
          }
        : null,
  }
})

import type { ArtboardDocument, CanvasElement, ImageElement, Page } from '../../types'
import { createDocument, createImage, createPage, createShape } from '../../utils/factory'
import { svgDataUrl } from '../../media/artwork'
import { planVideo } from './plan'
import { splitLayers, stillArtwork } from './split'
import { runFrames, type PageSource } from './run'
import { openArtwork, type CapturedPage } from './layers'
import { cropGeometry } from '../../utils/crop'
import type { Picture } from './draw'

const NS = 'https://gladoffice.com/ns/svg/1'
const MOVES = '<style>@keyframes m{to{transform:translateX(9px)}}</style><rect/>'
/** the SVG editor's saved file: animated, with its metadata */
const EDITOR = svgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:gladoffice="${NS}" viewBox="0 0 160 90">` +
    `<metadata><gladoffice:svg hash="ok"/></metadata>${MOVES}</svg>`,
)
/** another app's animated SVG */
const OTHER = svgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90">${MOVES}</svg>`,
)
const STILL = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')

const picture = (src: string, over: Partial<ImageElement> = {}) =>
  createImage({ id: 'a', src, x: 0, y: 0, width: 320, height: 180, naturalAspect: 16 / 9, ...over })

function docOf(elements: CanvasElement[], video = false): ArtboardDocument {
  const page: Page = { ...createPage(), elements: [createShape(), ...elements], advanceAfter: 2000 }
  const doc = { ...createDocument({ width: 640, height: 360 }), pages: [page] }
  return video ? { ...doc, kind: 'video' } : doc
}

const layersOf = (doc: ArtboardDocument) => {
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  const video = doc.kind === 'video'
  return { plan, meta: splitLayers(doc.pages[0]!, 640, 360, p.timeline, p.clicks, video).meta }
}

/** the frame loop over `doc` at 4 frames a second; the page draws each moment it is asked */
function frameJob(doc: ArtboardDocument) {
  const { plan, meta } = layersOf(doc)
  const asked: number[] = []
  const source: PageSource = {
    async page() {
      return {
        meta,
        layers: [],
        clips: [{ id: 'a', blob: new Blob(['svg']), loop: true, artwork: { duration: 1000 } }],
      } as unknown as CapturedPage
    },
    async sample() {
      return null
    },
    async artwork(_i, id, ms) {
      expect(id).toBe('a')
      asked.push(ms)
      return { image: { width: 160, height: 90, ms }, rect: { x: 0, y: 0, w: 160, h: 90 } } as never
    },
    release() {},
  }
  const getContext = () => ({ filter: 'none' })
  const canvas = { width: 320, height: 180, getContext } as unknown as OffscreenCanvas
  const sink = {
    add: async () => {},
    finish: async () => ({ blob: new Blob(), ext: 'webm' }),
    cancel: async () => {},
  }
  const job = { plan, fps: 4, width: 320, height: 180, placements: [] }
  return { asked, args: [job, source, canvas, sink] as const }
}

describe('SVG editor artwork in the video export', () => {
  it('the svg artwork code loads only when a document needs it', async () => {
    // first in this file: nothing has loaded the sampler yet
    const before = state.loaded
    expect(before).toBe(0)
    // no animated SVG editor picture: the sampler is not loaded
    for (const src of [OTHER, STILL]) {
      const doc = docOf([picture(src)])
      expect(await openArtwork(doc.pages[0]!, layersOf(doc).meta, 2)).toEqual([])
    }
    expect(state.loaded).toBe(before)

    // one: loaded, its clock handed over, and a moment asked of it at the layer's size
    const doc = docOf([picture(EDITOR)])
    const clips = await openArtwork(doc.pages[0]!, layersOf(doc).meta, 2)
    expect(state.loaded).toBe(before + 1)
    expect(
      clips.map((c) => ({ id: c.clip.id, artwork: c.clip.artwork, loop: c.clip.loop })),
    ).toEqual([{ id: 'a', artwork: { duration: 1000 }, loop: true }])
    expect(clips[0]!.size).toEqual({ width: 640, height: 360 })
    state.frames = []
    // Node cannot decode the SVG: no picture, but the moment was asked of the sampler
    const drawn: Picture | null = await clips[0]!.draw(250)
    expect(drawn).toBeNull()
    expect(state.frames).toEqual([250])
  })

  it('a frame is fitted into its box as the canvas shows it, whatever the picture’s fit', async () => {
    // a canvas draws an image's own size stretched to the box it is given; an <img> fits the
    // drawing into that box by its viewBox, unless the file has none
    const blobs: Blob[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => `blob:${blobs.push(b as Blob) - 1}`)
    vi.stubGlobal(
      'Image',
      class {
        src = ''
        width = 0
        height = 0
        async decode() {
          const root = await blobs[Number(this.src.slice(5))]!.text()
          const side = (name: string) => Number(new RegExp(` ${name}="([^"]+)"`).exec(root)![1])
          Object.assign(this, { width: side('width'), height: side('height') })
        }
      },
    )
    const drawImage = vi.fn()
    const context = { drawImage, scale() {}, translate() {} }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
    vi.stubGlobal('createImageBitmap', async () => ({}))
    /** how much wider than tall a unit of the drawing's picture is drawn */
    const distortion = async (el: ImageElement) => {
      const doc = docOf([el])
      const [clip] = await openArtwork(doc.pages[0]!, layersOf(doc).meta, 2)
      expect(await clip!.draw(0)).not.toBeNull()
      const [image, , , w, h] = drawImage.mock.lastCall!
      const { imgW, imgH } = cropGeometry(el)
      expect([w, h]).toEqual([imgW, imgH])
      return w / image.width / (h / image.height)
    }
    const square = { width: 300, height: 300 }
    const fits: Record<string, Partial<ImageElement>> = {
      cover: {},
      zoomed: { cropScale: 1.5, cropX: 0.2 },
      'its aspect not known yet': { naturalAspect: undefined },
      'PowerPoint’s stretch': { stretch: { l: 0, t: 0, r: 0, b: 0 } },
      'PowerPoint’s stretch, cropped': { stretch: { l: 0.25, t: 0, r: 0.25, b: 0 } },
    }
    const drawn: Record<string, string> = {}
    for (const [name, fit] of Object.entries(fits))
      drawn[name] = (await distortion(picture(EDITOR, { ...square, ...fit }))).toFixed(3)
    expect(drawn).toEqual(Object.fromEntries(Object.keys(fits).map((name) => [name, '1.000'])))
    const bare = svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:gladoffice="${NS}" width="160" height="90">` +
        `<metadata><gladoffice:svg hash="ok"/></metadata>${MOVES}</svg>`,
    )
    expect(
      await distortion(picture(bare, { ...square, stretch: { l: 0, t: 0, r: 0, b: 0 } })),
    ).toBeCloseTo(90 / 160, 5)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('a video export draws an SVG editor picture at its clock for every frame', async () => {
    // a layer of its own, its clock at the page's start in a design, its time in a video
    const design = layersOf(docOf([picture(EDITOR)])).meta
    expect(design.layers.filter((l) => l.media)).toEqual([
      expect.objectContaining({ media: 'a', clock: 0, artwork: true }),
    ])
    expect(design.targets.a).toMatchObject({ w: 320, h: 180 })
    const timed = docOf([picture(EDITOR, { time: { start: 500 } })], true)
    expect(layersOf(timed).meta.layers.find((l) => l.media)).toMatchObject({ clock: 500 })

    // in a design: every frame its moment, looping every second; a moment drawn is reused
    state.drawn = []
    const notes: string[] = []
    const design2 = frameJob(docOf([picture(EDITOR)]))
    await runFrames(...design2.args, { onProgress() {}, onNote: (n) => notes.push(n) })
    // (the last frame shows the page at its end: the loop back at its start)
    expect(state.drawn).toEqual([0, 250, 500, 750, 0, 250, 500, 0])
    expect(design2.asked).toEqual([0, 250, 500, 750])
    expect(notes).toEqual([])

    // in a video: nothing of it before its start, then its clock from there
    state.drawn = []
    const video = frameJob(timed)
    await runFrames(...video.args, { onProgress() {} })
    expect(state.drawn).toEqual([-1, -1, 0, 250, 500, 750, 0, 500])
  })

  it('an animated picture from another app is still in the video export with a notice', async () => {
    // not a layer of its own: it is drawn in its page's picture (still, artworkStill)
    expect(layersOf(docOf([picture(OTHER)])).meta.layers.some((l) => l.media)).toBe(false)
    const pages = (src: string) => docOf([picture(src)]).pages
    expect(stillArtwork(pages(OTHER))).toBe(true)
    expect(stillArtwork(pages(EDITOR))).toBe(false)
    expect(stillArtwork(pages(STILL))).toBe(false)
    // in a group too, but not when hidden
    const group = (hidden: boolean): CanvasElement => ({
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      opacity: 1,
      ...(hidden ? { hidden } : {}),
      children: [picture(OTHER)],
    })
    expect(stillArtwork(docOf([group(false)]).pages)).toBe(true)
    expect(stillArtwork(docOf([group(true)]).pages)).toBe(false)

    // an editor file its sampler cannot open (changed outside the editor) shows still too
    const changed = svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:gladoffice="${NS}">` +
        `<metadata><gladoffice:svg hash="changed"/></metadata>${MOVES}</svg>`,
    )
    const doc = docOf([picture(changed)])
    const { meta } = layersOf(doc)
    expect(await openArtwork(doc.pages[0]!, meta, 1)).toEqual([])
    state.drawn = []
    const notes: string[] = []
    const { args } = frameJob(doc)
    const source = { ...args[1], page: async () => ({ meta, layers: [], clips: [] }) as never }
    await runFrames(args[0], source, args[2], args[3], {
      onProgress() {},
      onNote: (n) => notes.push(n),
    })
    // the layer's own picture (the still) throughout, with the notice and not the poster's
    expect(state.drawn.every((d) => d === -1 || d === null)).toBe(true)
    expect(notes).toContain('artwork-still')
    expect(notes).not.toContain('poster')
  })
})
