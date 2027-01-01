// SPDX-License-Identifier: Apache-2.0
// A recorded talk as a video (docs/spec/editors/design-slide-tools.md, Record a talk).
import { describe, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { sampleTimeline } from '../animation/sample'
import { buildTimeline, pageContext } from '../animation/timeline'
import { createMedia } from '../media/media'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  MediaElement,
  Page,
  Template,
} from '../types'
import { cleanClipShape } from '../animation/clip-shape'
import { editor } from '../store/editorStore.svelte'
import { cameraBox, placeOf, recordingSummary, setCameraLook } from './camera'
import type { TalkCamera, TalkRecording } from '../types-show'
import { createDocument, createShape, createText } from '../utils/factory'
import { planAudio } from '../export/video/audio-plan'
import { planVideo } from '../export/video/plan'
import { templateScenes } from './scenes'
import { talkVideo } from './talk-video'

const fade = (more: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  trigger: 'click',
  duration: 400,
  delay: 0,
  order: 0,
  ...more,
})
const page = (id: string, elements: CanvasElement[] = [], more: Partial<Page> = {}): Page => ({
  id,
  background: '#ffffff',
  elements,
  ...more,
})
const box = (id: string, ...animations: ElementAnimation[]) =>
  createShape({
    id,
    ...(animations.length ? { animation: animations[0], animations: animations.slice(1) } : {}),
  })

function deck(pages: Page[], recording: TalkRecording): ArtboardDocument {
  return { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck', pages, recording }
}

/** the sounds the whole video plays: the file, when, how long and from where in it */
const heard = (video: ArtboardDocument) =>
  planAudio(video, planVideo(video, { perPage: 5000 })).map(({ src, start, duration, offset }) => [
    src.split(',')[1],
    start,
    duration,
    offset,
  ])

/** how much of an element of scene `k` shows `t` ms into it */
function opacity(video: ArtboardDocument, k: number, id: string, t: number): number {
  const scene = video.pages[k]!
  const timeline = buildTimeline(scene, pageContext(video, scene))
  const state = sampleTimeline(timeline, t).get(id)
  return state && !state.visible ? 0 : (state?.opacity ?? 1)
}

describe('a recorded talk as a video', () => {
  it('the pen draws as it was drawn and goes when it was erased', () => {
    const video = talkVideo(
      deck([page('a'), page('b')], {
        duration: 9000,
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 4000 },
          { page: 'a', at: 6000, back: true },
        ],
        ink: [{ page: 'a', at: 1000, end: 1600, gone: 7000, d: 'M100 200 L300 200 L300 260' }],
      }),
    )!
    const [first, other, again] = video.pages.map((p) => p.elements)
    expect(other).toEqual([])
    expect(first).toMatchObject([
      {
        x: 100,
        y: 200,
        width: 200,
        height: 60,
        stroke: '#e81123',
        strokeWidth: 6,
        animation: { effect: 'draw-on', at: 1000, duration: 600, easing: 'linear' },
      },
    ])
    expect(first![0]).not.toHaveProperty('time')
    // it stands when its slide comes back, until it is erased
    expect(again![0]).not.toHaveProperty('animation')
    expect(again![0]!.time).toEqual({ end: 1000 })
  })

  it("the laser's dot is where it pointed", () => {
    const trail = Array.from({ length: 100 }, (_, k): [number, number, number] => [
      5000 + k * 50,
      200 + k * 10,
      300,
    ])
    const video = talkVideo(
      deck([page('a'), page('b')], {
        duration: 11_000,
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 4000 },
        ],
        laser: [trail],
      }),
    )!
    expect(video.pages[0]!.elements).toEqual([])
    const [scene] = video.pages.slice(1)
    const timeline = buildTimeline(scene!, pageContext(video, scene!))
    for (const at of [1000, 2525, 4100, 5900]) {
      const state = sampleTimeline(timeline, at)
      const on = scene!.elements.filter(({ time }) => at >= (time!.start ?? 0) && at < time!.end!)
      expect(on).toHaveLength(1)
      const [dot] = on
      const middle = dot!.x + dot!.width / 2 + (state.get(dot!.id)?.x ?? 0)
      expect(middle).toBeCloseTo(200 + (at - 1000) / 5, 0)
    }
    expect(scene!.elements.at(-1)!.time!.end).toBe(5950)
    // over the slide, whatever the page's camera does
    expect(scene!.elements.every((el) => el.depth === null)).toBe(true)
  })

  it('a slide too short for a scene leaves none of its hidden picture in the one before', () => {
    const src = 'data:video/webm;base64,AA=='
    const video = talkVideo(
      deck([page('a'), page('b'), page('c')], {
        duration: 6000,
        camera: { clips: [{ src, at: 0, duration: 6000 }], hidden: ['b'] },
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 3000 },
          { page: 'c', at: 3400 },
        ],
      }),
    )!
    const media = video.pages.map((p) =>
      p.elements.map((el) => el.type === 'media' && [el.time, el.clip?.offset]),
    )
    expect(media).toEqual([[[{ end: 3000 }, undefined]], [[undefined, 3400]]])
  })

  it('a resting laser stays across a split of its slide', () => {
    const at = 590_000
    const video = talkVideo(
      deck([page('a')], {
        duration: 620_000,
        slides: [{ page: 'a', at: 0 }],
        laser: [
          [
            [at, 100, 100],
            [at + 19_950, 100, 100],
            [at + 20_000, 200, 100],
          ],
        ],
      }),
    )!
    const times = video.pages.map((p) => p.elements.map((el) => el.time))
    expect(times).toEqual([
      [{ start: 590_000, end: 600_000 }],
      [{ end: 9950 }, { start: 9950, end: 10_000 }],
    ])
  })

  it('is exported whole, however long it was', () => {
    const hour = 3_600_000
    const video = talkVideo(deck([page('a')], { duration: hour, slides: [{ page: 'a', at: 0 }] }))!
    const plan = planVideo(video, { perPage: 5000, longest: Infinity })
    expect(plan.pages.reduce((sum, p) => sum + p.duration, 0)).toBe(hour)
  })

  it('each time a slide was shown is a scene of its length', () => {
    const video = talkVideo(
      deck([page('a'), page('b', [], { hidden: true })], {
        duration: 9000,
        voice: [
          { src: 'data:audio/webm;base64,AAAA', at: 10, duration: 3990 },
          { src: 'data:audio/webm;base64,AAAB', at: 4000, duration: 5000 },
        ],
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 4000 },
          { page: 'a', at: 7000, back: true },
        ],
      }),
    )!
    expect(video.kind).toBe('video')
    expect(video).not.toHaveProperty('recording')
    expect(video.pages.map((p) => [p.advanceAfter, p.hidden])).toEqual([
      [4000, undefined],
      [3000, undefined],
      [2000, undefined],
    ])
    expect(new Set(video.pages.map((p) => p.id)).size).toBe(3)
    expect(heard(video)).toEqual([
      ['AAAA', 10, 3990, 0],
      ['AAAB', 4000, 3000, 0],
      ['AAAB', 7000, 2000, 3000],
    ])
  })

  describe('the voice', () => {
    // as recorded: a slide's clip begins a moment after the slide
    const clip = (src: string, at: number, end: number) => ({
      src: `data:audio/webm;base64,${src}`,
      at,
      duration: end - at,
    })
    const talk = () =>
      talkVideo(
        deck([page('a'), page('b'), page('c')], {
          duration: 9000,
          voice: [clip('AAAA', 30, 4120), clip('AAAB', 4120, 7150), clip('AAAC', 7150, 9000)],
          slides: [
            { page: 'a', at: 0 },
            { page: 'b', at: 4000 },
            { page: 'c', at: 7000 },
          ],
        }),
      )!

    it('what was said on a deleted or hidden scene is not heard, and the rest goes with its scenes', () => {
      const video = talk()
      const left = [
        ['AAAA', 30, 3970, 0],
        ['AAAB', 4000, 150, 2880],
        ['AAAC', 4150, 1850, 0],
      ]
      const [a, b, c] = video.pages as [Page, Page, Page]
      expect(heard({ ...video, pages: [a, { ...b, hidden: true }, c] })).toEqual(left)
      expect(heard({ ...video, pages: [a, c] })).toEqual(left)
      expect(heard({ ...video, pages: [c, a] })[0]).toEqual(['AAAB', 0, 150, 2880])
    })

    it('a sentence over a change of slides is whole', () => {
      const parts = heard(talk())
      expect(parts).toEqual([
        ['AAAA', 30, 3970, 0],
        ['AAAA', 4000, 120, 3970],
        ['AAAB', 4120, 2880, 0],
        ['AAAB', 7000, 150, 2880],
        ['AAAC', 7150, 1850, 0],
      ])
    })
  })

  it("the camera's clips stand in their corner at their times, and not on a hidden slide", () => {
    const src = 'data:video/webm;base64,AAAA'
    const slides = [
      { page: 'a', at: 0 },
      { page: 'b', at: 4000 },
      { page: 'c', at: 7000 },
    ]
    const clips = [
      { src, at: 100, duration: 3900 },
      { src, at: 4030, duration: 2980 },
      { src, at: 7040, duration: 1960 },
    ]
    const pictures = (camera: Partial<TalkCamera>) =>
      talkVideo(
        deck([page('a'), page('b'), page('c')], {
          duration: 9000,
          slides,
          screens: [{ at: 1000, end: 2000, color: 'black' }],
          camera: { clips, ...camera },
        }),
      )!.pages.map((p) => p.elements.filter((el) => el.type === 'media'))
    const [first, second, third] = pictures({})
    expect(first).toMatchObject([
      {
        kind: 'video',
        mimeType: 'video/webm',
        x: 1460,
        y: 805,
        width: 422,
        height: 237,
        fit: 'cover',
        clip: { muted: true, still: true },
        depth: null,
        time: { start: 100 },
      },
    ])
    // the clip before stands on its last picture until the next one begins
    expect(second!.map((el) => el.time)).toEqual([{ end: 30 }, { start: 30 }])
    expect(second![0]).toMatchObject({ clip: { offset: 3900 }, duration: 3900 })
    expect(third).toHaveLength(2)
    const round = pictures({ shape: 'round', corner: 'top-left', size: 'large', hidden: ['b'] })
    expect(round.map((els) => els.length)).toEqual([1, 0, 2])
    expect(round[0]).toMatchObject([
      { x: 38, y: 38, width: 432, height: 432, clipShape: { circle: [50, 50, 50] } },
    ])
    // anywhere on the slide, whole at each edge
    const placed = (look: Partial<TalkCamera>) => pictures(look)[0]![0]!
    expect(placed({ place: [0.5, 0], shape: 'hexagon' })).toMatchObject({
      ...{ x: 802, y: 0, width: 317, height: 275 },
      clipShape: { polygon: [25, 0, 75, 0, 100, 50, 75, 100, 25, 100, 0, 50] },
    })
    const heart = placed({ place: [1, 1], shape: 'heart' })
    expect([heart.x + heart.width, heart.y + heart.height]).toEqual([1920, 1080])
    expect(cleanClipShape(heart.clipShape)).toEqual(heart.clipShape)
  })

  it('a camera picture in a corner is moved from where it is, and a corner takes it back', () => {
    const slide = { width: 1920, height: 1080 }
    const camera: TalkCamera = { clips: [] }
    setCameraLook(camera, { place: placeOf(camera, slide) })
    expect(camera.place).toEqual([0.97, 0.95])
    const [free, corner] = [camera, {}].map((look) => cameraBox(look, slide))
    expect(Math.abs(free!.x - corner!.x) + Math.abs(free!.y - corner!.y)).toBeLessThan(15)
    setCameraLook(camera, { size: 'large' })
    expect(camera.place).toBeDefined()
    setCameraLook(camera, { corner: 'bottom-right' })
    expect(camera).toEqual({ clips: [], size: 'large' })
  })

  it('a camera clip runs on over a split of its slide', () => {
    const video = talkVideo(
      deck([page('a')], {
        duration: 700_000,
        slides: [{ page: 'a', at: 0 }],
        camera: { clips: [{ src: 'data:video/mp4;base64,AAAA', at: 0, duration: 700_000 }] },
      }),
    )!
    const media = video.pages.map((p) => p.elements[0] as MediaElement)
    expect(media.map((el) => el.clip)).toEqual([
      { muted: true, still: true },
      { muted: true, still: true, offset: 600_000 },
    ])
  })

  it('a click plays its build when it was clicked', () => {
    const video = talkVideo(
      deck([page('a'), page('b', [box('one', fade()), box('two', fade({ order: 1 }))])], {
        duration: 9000,
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 2000, clicks: [3000, 6000] },
        ],
      }),
    )!
    expect(opacity(video, 1, 'one', 990)).toBe(0)
    expect(opacity(video, 1, 'one', 1400)).toBe(1)
    expect(opacity(video, 1, 'two', 3990)).toBe(0)
    expect(opacity(video, 1, 'two', 4400)).toBe(1)
  })

  describe('a slide with a timeline', () => {
    const at = (ms: number, order: number) => fade({ trigger: 'auto', at: ms, order })
    const film = createMedia({
      kind: 'video',
      src: 'data:video/mp4;base64,AAAA',
      mimeType: 'video/mp4',
    })
    const timed = () =>
      page(
        'a',
        [box('one', at(500, 0)), box('two', at(1500, 1)), box('late'), { ...film, id: 'film' }],
        {
          timeline: { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] },
        },
      )
    const talk = (clicks: number[], back?: true) => {
      const slide = timed()
      slide.elements[2]!.time = { start: 2000 }
      const slides = [{ page: 'a', at: 0, clicks, ...(back ? { back } : {}) }]
      return talkVideo(deck([slide], { duration: 9000, slides }))!
    }
    const commands = (video: ArtboardDocument) =>
      effectsOf(video.pages[0]!.elements.find((el) => el.id === 'film')!).map((a) => [
        a.effect,
        a.at,
      ])

    it('its segments play when they were clicked on, and stand still between', () => {
      const video = talk([1000, 4000, 5000, 7000, 8000])
      expect(video.pages[0]).not.toHaveProperty('timeline')
      expect(opacity(video, 0, 'one', 490)).toBe(0)
      expect(opacity(video, 0, 'one', 900)).toBe(1)
      expect(opacity(video, 0, 'two', 4490)).toBe(0)
      expect(opacity(video, 0, 'two', 4900)).toBe(1)
      expect(video.pages[0]!.elements[2]!.time).toEqual({ start: 7000 })
      expect(commands(video)).toEqual([
        ['play', 0],
        ['pause', 1000],
        ['play', 4000],
        ['pause', 5000],
        ['play', 7000],
      ])
    })

    it('a clip started by its own Play stands still at the pause points too', () => {
      const step = (effect: 'play' | 'pause', ms: number, order: number) => ({
        ...at(ms, order),
        effect,
        duration: 0,
      })
      const slide = timed()
      slide.elements[3]!.animations = [step('play', 200, 2), step('pause', 2500, 3)]
      const slides = [{ page: 'a', at: 0, clicks: [1000, 4000, 5000, 7000, 8000] }]
      expect(commands(talkVideo(deck([slide], { duration: 9000, slides }))!)).toEqual([
        ['play', 200],
        ['pause', 7500],
        ['pause', 1000],
        ['play', 4000],
        ['pause', 5000],
        ['play', 7000],
      ])
    })

    it('a click that jumped to the pause point shows what came before it at once', () => {
      const video = talk([200, 4000])
      expect(opacity(video, 0, 'one', 190)).toBe(0)
      expect(opacity(video, 0, 'one', 210)).toBe(1)
      expect(opacity(video, 0, 'two', 4900)).toBe(1)
      // the talk never came to the last segment
      expect(video.pages[0]!.elements[2]!.hidden).toBe(true)
    })

    it('come back to, it stands at its end', () => {
      const video = talk([], true)
      expect([opacity(video, 0, 'one', 40), opacity(video, 0, 'two', 40)]).toEqual([1, 1])
      expect(video.pages[0]!.elements[2]).not.toHaveProperty('time')
      expect(commands(video)).toEqual([['pause', 0]])
    })
  })

  it('a click on an element plays the effects it starts, each time', () => {
    const video = talkVideo(
      deck([page('a', [box('key'), box('door', fade({ clickOn: 'key' }))])], {
        duration: 5000,
        slides: [{ page: 'a', at: 0, on: [{ at: 1000, id: 'key' }] }],
      }),
    )!
    expect(opacity(video, 0, 'door', 990)).toBe(0)
    expect(opacity(video, 0, 'door', 1400)).toBe(1)
  })

  it('a build never clicked in is not there', () => {
    const text = createText({ id: 'list', text: 'one\ntwo' })
    text.animation = fade({ order: 1, byParagraph: true, sound: 'pop' })
    const video = talkVideo(
      deck([page('a', [box('one', fade()), text, box('last', fade({ order: 2 }))])], {
        duration: 4000,
        slides: [{ page: 'a', at: 0, clicks: [1000, 2000] }],
      }),
    )!
    const [one, list, last] = video.pages[0]!.elements
    expect([one!.hidden, list!.hidden, last!.hidden]).toEqual([undefined, undefined, true])
    // the second paragraph was never clicked in: not under the next slide's transition either
    const paragraphs = [list!.animation!, ...(list!.animations ?? [])]
    expect(paragraphs.map((a) => [a.params?.paragraph, a.at, a.sound])).toEqual([
      [0, 2000, 'pop'],
      [1, 1_200_000, undefined],
    ])
  })

  it('a slide come back to stands finished', () => {
    const video = talkVideo(
      deck(
        [
          page('a', [box('in', fade()), box('out', fade({ effect: 'fade-out', order: 1 }))], {
            transition: { effect: 'push', duration: 500 },
          }),
        ],
        {
          duration: 2000,
          slides: [{ page: 'a', at: 0, back: true }],
        },
      ),
    )!
    expect(video.pages[0]).not.toHaveProperty('transition')
    expect(opacity(video, 0, 'in', 40)).toBe(1)
    expect(opacity(video, 0, 'out', 40)).toBe(0)
  })

  describe('a slide deleted since goes with what was said on it', () => {
    /** `a` is shown twice; a clip for each time a slide was shown, named for its second */
    const shown: [string, number, number][] = [
      ['a', 0, 2000],
      ['b', 2000, 5000],
      ['a', 5000, 6000],
      ['c', 6000, 9000],
    ]
    const recording: TalkRecording = {
      duration: 9000,
      voice: shown.map(([, at, end]) => ({
        src: `data:audio/webm;base64,AAA${at / 1000}`,
        at,
        duration: end - at,
      })),
      slides: shown.map(([page, at]) => ({ page, at })),
      ink: [{ page: 'c', at: 7000, end: 7500, d: 'M0 0 L9 9' }],
      screens: [{ at: 4000, end: 5500, color: 'black' }],
    }
    const left = (...ids: string[]) =>
      deck(
        ids.map((id) => page(id)),
        recording,
      )

    it.each([
      ['in the middle', ['a', 'c'], ['AAA0', 0, 2000], ['AAA5', 2000, 1000], ['AAA6', 3000, 3000]],
      ['the first, shown twice', ['b', 'c'], ['AAA2', 0, 3000], ['AAA6', 3000, 3000]],
      ['the last', ['a', 'b'], ['AAA0', 0, 2000], ['AAA2', 2000, 3000], ['AAA5', 5000, 1000]],
      ['all but one', ['c'], ['AAA6', 0, 3000]],
    ] as const)('%s', (_, ids, ...parts) => {
      const doc = left(...ids)
      const video = talkVideo(doc)!
      expect(heard(video).map((part) => part.slice(0, 3))).toEqual(parts)
      const length = video.pages.reduce((sum, p) => sum + p.advanceAfter!, 0)
      expect(length).toBe(parts.reduce((sum, [, , ms]) => sum + Number(ms), 0))
      expect(recordingSummary(doc, recording)).toMatchObject({
        duration: length,
        slides: parts.length,
      })
    })

    it('the pen and a black screen keep their places on the others', () => {
      const [, again, last] = talkVideo(left('a', 'c'))!.pages.map((p) =>
        p.elements.filter((el) => el.type === 'shape'),
      )
      expect(again).toMatchObject([{ fill: '#000000', time: { end: 500 } }])
      expect(last).toMatchObject([{ animation: { effect: 'draw-on', at: 1000 } }])
    })

    it('its last camera picture does not stand on the next slide', () => {
      const clip = (src: string, at: number, end: number) => ({
        src: `data:video/webm;base64,${src}`,
        at,
        duration: end - at,
      })
      const talk: TalkRecording = {
        duration: 9000,
        // as after recording `b` again: the next clip begins a moment after its slide
        camera: {
          clips: [clip('AAAA', 0, 2000), clip('BBBB', 2000, 5000), clip('CCCC', 5150, 9000)],
        },
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 2000 },
          { page: 'c', at: 5000 },
        ],
      }
      const pictures = (...ids: string[]) =>
        talkVideo(
          deck(
            ids.map((id) => page(id)),
            talk,
          ),
        )!.pages.map((p) =>
          p.elements.flatMap((el) => (el.type === 'media' ? [[el.src.slice(-4), el.time]] : [])),
        )
      expect(pictures('a', 'b', 'c')[2]).toEqual([
        ['BBBB', { end: 150 }],
        ['CCCC', { start: 150 }],
      ])
      expect(pictures('a', 'c')).toEqual([[['AAAA', undefined]], [['CCCC', { start: 150 }]]])
    })

    it('a slide passed over in the talk is still covered by the one before', () => {
      const slides = [
        { page: 'a', at: 0 },
        { page: 'b', at: 2000 },
        { page: 'gone', at: 2300 },
        { page: 'c', at: 5000 },
      ]
      const video = talkVideo({ ...left('a', 'b', 'c'), recording: { duration: 9000, slides } })!
      expect(video.pages.map((p) => [p.id, p.advanceAfter])).toEqual([
        ['a', 2300],
        ['c', 4000],
      ])
    })

    it('none is left', () => {
      expect(talkVideo(left('new'))).toBeNull()
      expect(recordingSummary(left('new'), recording)).toEqual({ duration: 0, slides: 0 })
    })

    it('Undo brings the words back; a slide cut and pasted is a new one, without them', () => {
      editor.loadDoc(left('a', 'b', 'c'))
      const words = () => heard(talkVideo(editor.documentNow)!).map(([src]) => src)
      const all = ['AAA0', 'AAA2', 'AAA5', 'AAA6']
      editor.copyPage(1)
      editor.deletePage(1)
      expect(words()).toEqual(['AAA0', 'AAA5', 'AAA6'])
      editor.undo()
      expect(words()).toEqual(all)
      editor.movePage(1, 2)
      expect(words()).toEqual(all)
      editor.deletePage(2)
      editor.pastePages(0)
      expect(editor.doc.pages).toHaveLength(3)
      expect(words()).toEqual(['AAA0', 'AAA5', 'AAA6'])
      expect(editor.doc.recording).toEqual(recording)
    })
  })

  it('a very short visit is skipped and a very long one is split', () => {
    const minute = 60_000
    const video = talkVideo(
      deck(
        [page('a'), page('b'), page('c', [box('one', fade()), box('two', fade({ order: 1 }))])],
        {
          duration: 16 * minute,
          slides: [
            { page: 'a', at: 0 },
            { page: 'b', at: minute },
            { page: 'c', at: minute + 200, clicks: [2 * minute, 13 * minute] },
          ],
        },
      ),
    )!
    expect(video.pages.map((p) => p.advanceAfter)).toEqual([
      minute + 200,
      10 * minute,
      5 * minute - 200,
    ])
    const second = video.pages[2]!.elements
    expect(opacity(video, 2, second[0]!.id, 40)).toBe(1)
    expect(opacity(video, 2, second[1]!.id, minute)).toBe(0)
    expect(opacity(video, 2, second[1]!.id, 2 * minute + 400)).toBe(1)
  })

  it('a rest too short for a scene is made longer, not the talk', () => {
    const lengths = (duration: number) =>
      talkVideo(deck([page('a')], { duration, slides: [{ page: 'a', at: 0 }] }))!.pages.map(
        (p) => p.advanceAfter,
      )
    expect(lengths(600_100)).toEqual([599_600, 500])
  })

  it('a slide a zoom brought zooms in instead of its own transition', () => {
    const push = { transition: { effect: 'push' as const, duration: 500 } }
    const video = talkVideo(
      deck([page('a'), page('b', [], push)], {
        duration: 3000,
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 1000, zoom: true },
        ],
      }),
    )!
    expect(video.pages[1]!.transition).toEqual({ effect: 'zoom', duration: 700 })
  })

  it('a black screen covers the slides while it lasted, over two of them', () => {
    const video = talkVideo(
      deck([page('a'), page('b')], {
        duration: 8000,
        slides: [
          { page: 'a', at: 0 },
          { page: 'b', at: 4000 },
        ],
        screens: [{ at: 3000, end: 5000, color: 'black' }],
      }),
    )!
    const covers = video.pages.map((p) => p.elements.at(-1))
    expect(covers).toMatchObject([
      { fill: '#000000', width: 1920, height: 1080, time: { start: 3000 } },
      { fill: '#000000', time: { end: 1000 } },
    ])
  })

  it('a clip never started stays still, and a slide number keeps its number', () => {
    const clip = {
      ...createShape({ id: 'clip' }),
      type: 'media',
      kind: 'video',
      src: '',
    } as unknown as CanvasElement
    const video = talkVideo(
      deck(
        [page('a'), page('b', [clip, createText({ id: 'n', field: 'slide-number', text: '#' })])],
        {
          duration: 2000,
          slides: [{ page: 'b', at: 0 }],
        },
      ),
    )!
    const [still, number] = video.pages[0]!.elements
    expect(still!.animation).toMatchObject({ effect: 'pause', trigger: 'auto', at: 0 })
    // nor does one that played play again when its slide is come back to
    const played = { ...clip, animation: fade({ effect: 'play', trigger: 'auto' }) }
    const back = { duration: 2000, slides: [{ page: 'a', at: 0, back: true as const }] }
    const again = talkVideo(deck([page('a', [played])], back))!
    expect(again.pages[0]!.elements[0]!.animation).toMatchObject({ effect: 'pause' })
    expect(number).toMatchObject({ text: '2' })
    expect(number).not.toHaveProperty('field')
  })
})

describe('a presentation template as a video', () => {
  const template = (pages: Page[], more: Partial<Template> = {}): Template => ({
    id: 'pitch',
    name: 'Pitch',
    category: 'presentation',
    tags: [],
    width: 1920,
    height: 1080,
    palette: [],
    pages,
    ...more,
  })

  it("each slide is a scene as long as the deck's own video shows it", () => {
    const source = template([
      page('a', [
        box('auto', fade({ trigger: 'auto', duration: 600 })),
        box('first', fade()),
        box('second', fade({ order: 1, duration: 4000 })),
      ]),
      page('b', [box('still')], {
        transition: { effect: 'push', duration: 700 },
        transitionSound: { src: 'whoosh', name: 'Whoosh' },
      }),
    ])
    const before = structuredClone(source)
    const video = templateScenes(source)
    expect(source).toEqual(before)
    expect(video).toMatchObject({ id: 'pitch', category: 'video', width: 1920 })
    const [a, b] = video.pages
    // builds a second apart, then a second and a half after the last one
    expect(a!.elements.map((el) => effectsOf(el)[0])).toMatchObject([
      { trigger: 'auto', at: 0, duration: 600 },
      { trigger: 'auto', at: 1600, duration: 400 },
      { trigger: 'auto', at: 3000, duration: 4000 },
    ])
    expect(a!.advanceAfter).toBe(8500)
    expect(b).toMatchObject({
      advanceAfter: 5000,
      transition: { effect: 'push', duration: 700 },
      transitionSound: { src: 'whoosh' },
    })
  })

  it('keeps every slide, a timeline with a hold at its pause points and a loop', () => {
    const { pages } = templateScenes(
      template([
        page('a', [], { hidden: true }),
        page(
          'b',
          [
            box('late', fade({ trigger: 'auto', at: 3000 })),
            box('loop', fade({ trigger: 'loop' })),
          ],
          {
            timeline: { length: 6000, segments: [{ start: 0 }, { start: 2000 }] },
          },
        ),
      ]),
    )
    expect(pages.map((p) => [p.id, p.advanceAfter])).toEqual([
      ['a', 5000],
      ['b', 7500],
    ])
    expect(pages[1]).not.toHaveProperty('timeline')
    expect(pages[1]!.elements.map((el) => effectsOf(el)[0])).toMatchObject([
      { trigger: 'auto', at: 4500 },
      { trigger: 'loop' },
    ])
  })

  it('a fly-through takes its way before the slide begins', () => {
    const stops = { a: { t: 0 }, b: { t: 1 } }
    const { pages, flyThrough } = templateScenes(
      template([page('a'), page('b', [box('in', fade())])], {
        flyThrough: { kind: 'road', theme: 'dusk', stops } as unknown as Template['flyThrough'],
      }),
    )
    expect(Object.keys(flyThrough!.stops!)).toEqual(['a', 'b'])
    const travel = pages[1]!.advanceAfter! - 5000
    expect(travel).toBeGreaterThan(0)
    expect(effectsOf(pages[1]!.elements[0]!)[0]!.at).toBe(travel + 1000)
    // one page of it joins a video that does not fly
    const alone = templateScenes(
      template([page('a'), page('b', [box('in', fade())])], {
        flyThrough: { kind: 'road', theme: 'dusk', stops } as unknown as Template['flyThrough'],
      }),
      false,
    )
    expect(alone.pages[1]!.advanceAfter).toBe(5000)
    expect(effectsOf(alone.pages[1]!.elements[0]!)[0]!.at).toBe(1000)
  })

  it("what another element's click starts stands there, as in the deck's own video", () => {
    const { pages } = templateScenes(
      template([page('a', [box('button'), box('answer', fade({ clickOn: 'button' }))])]),
    )
    expect(pages[0]!.elements[1]).not.toHaveProperty('hidden')
    expect(effectsOf(pages[0]!.elements[1]!)).toEqual([])
  })

  it('a clip a timeline starts with its own Play still plays', () => {
    const play: ElementAnimation = {
      effect: 'play',
      trigger: 'auto',
      duration: 0,
      delay: 0,
      order: 0,
      at: 1000,
    }
    const clip = createMedia({
      kind: 'video',
      src: 'data:video/mp4;base64,AAAA',
      mimeType: 'video/mp4',
    })
    const { pages } = templateScenes(
      template([
        page('a', [{ ...clip, id: 'film', animation: play }], {
          timeline: { length: 6000, segments: [{ start: 0 }] },
        }),
      ]),
    )
    expect(effectsOf(pages[0]!.elements[0]!)).toMatchObject([{ effect: 'play', at: 1000 }])
  })
})
