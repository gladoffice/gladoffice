// SPDX-License-Identifier: Apache-2.0
// Slides as video clips in a PowerPoint file (docs/spec/editors/design-animation.md, Animated
// presentations, PowerPoint).
import { beforeEach, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { importPptx } from '@gladoffice/pptx-artboard'
import type { ArtboardDocument, ElementAnimation, MediaElement, Page } from '../types'
import { effectsOf } from '../animation/effects'
import { createDocument, createImage, createPage, createText } from '../utils/factory'
import { clipSlides, withSlideClips } from './pptx-clips'
import { toPptx } from './pptx-file'

const { exportVideo } = vi.hoisted(() => ({ exportVideo: vi.fn() }))
vi.mock('./video', () => ({ exportVideo, VideoUnsupportedError: class extends Error {} }))
vi.mock('../media/import', () => ({
  videoFrame: async () => ({ poster: 'data:image/jpeg;base64,/9j/', aspect: 16 / 9 }),
}))

const fade = (at: number, extra: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  at,
  ...extra,
})
const slide = (animation: ElementAnimation, extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  timeline: { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] },
  elements: [{ ...createText({ text: 'Sales grew', x: 0, y: 0, width: 900 }), animation }],
  ...extra,
})
const deck = (pages: Page[], extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages,
  ...extra,
})

beforeEach(() => {
  exportVideo.mockReset()
  exportVideo.mockImplementation(async (_doc, _options, hooks) => {
    hooks.onProgress(30, 30, false)
    return { blob: new Blob(['mp4']), ext: 'mp4', notes: [] }
  })
})

it('only a slide whose timeline clicks cannot carry is offered as clips', () => {
  const across = slide(fade(900))
  const loop = slide(fade(0, { effect: 'pulse', trigger: 'loop' }))
  const { timeline: _, ...clicks } = across
  expect(clipSlides(deck([slide(fade(1000)), across, clicks, loop]))).toEqual([1, 3])
  expect(clipSlides(deck([across], { recording: { slides: [] } as never }))).toEqual([])
})

it('a slide becomes a clip for each part, and a click shows and starts the next', async () => {
  const page = slide(fade(900), {
    transitionSound: 'whoosh',
    notes: 'Hello',
    timeline: { length: 3000, segments: [{ start: 0 }, { start: 1000, notes: 'Now' }] },
  })
  page.elements.push({ ...createImage({}), alt: 'A rising line' })
  page.elements.push({ ...createImage({}), alt: 'Not shown', hidden: true })
  const progress: number[][] = []
  const doc = await withSlideClips(deck([createPage(), page]), [1], {
    onProgress: (...at) => progress.push(at),
  })
  const [first, second] = doc.pages[1]!.elements as MediaElement[]
  expect(first).toMatchObject({ type: 'media', x: 0, y: 0, width: 1920, height: 1080 })
  expect(first!.alt).toBe('Sales grew\nA rising line')
  expect(effectsOf(first!).map((a) => [a.effect, a.trigger])).toEqual([['play', 'auto']])
  expect(effectsOf(second!).map((a) => [a.effect, a.trigger])).toEqual([
    ['fade', 'click'],
    ['play', 'click'],
  ])
  expect(doc.pages[1]).toMatchObject({ notes: 'Hello\nNow', transitionSound: 'whoosh' })
  expect(doc.pages[1]!.timeline).toBeUndefined()
  const asked = exportVideo.mock.calls.map(([d, o]) => [
    d.pages[1].transitionSound,
    o.pages,
    o.part,
  ])
  expect(asked).toEqual([
    [undefined, [1], { from: 0, to: 1000 }],
    [undefined, [1], { from: 1000, to: 3000 }],
  ])
  // the second counts on from the first one's 30 frames
  expect(progress).toEqual([
    [30, 90],
    [60, 90],
  ])
})

it('PowerPoint gets the clips with their clicks', async () => {
  const made = await toPptx(await withSlideClips(deck([slide(fade(900))]), [0]))
  expect(made).toMatchObject({ lost: [], effects: [], settings: [] })
  const slide1 = strFromU8(unzipSync(made.bytes)['ppt/slides/slide1.xml']!)
  expect(slide1.match(/descr="Sales grew"/g)).toHaveLength(1)
  const { doc } = await importPptx(made.bytes)
  const clips = doc.pages[0]!.elements as MediaElement[]
  expect(clips.map((el) => el.kind)).toEqual(['video', 'video', 'video'])
  const played = clips.map((el) => effectsOf(el).find((a) => a.effect === 'play')!)
  expect(played.map((a) => a.trigger)).toEqual(['auto', 'click', 'click'])
  expect(new Set(played.map((a) => a.order)).size).toBe(3)
})

it('a browser that writes no MP4 makes no file', async () => {
  exportVideo.mockImplementation(async () => ({ blob: new Blob(['x']), ext: 'webm', notes: [] }))
  await expect(withSlideClips(deck([slide(fade(900))]), [0])).rejects.toThrow('cannot write MP4')
})
