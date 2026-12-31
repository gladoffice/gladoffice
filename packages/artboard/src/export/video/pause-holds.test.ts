// SPDX-License-Identifier: Apache-2.0
// The pause points of a slide's timeline in a video (docs/spec/editors/design-animation.md,
// Animated presentations, Exports).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import { createMedia } from '../../media/media'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { planAudio } from './audio-plan'
import { pageFrames, planVideo, videoAt } from './plan'

const at = (ms: number, extra: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  at: ms,
  ...extra,
})
const say = (words: number, extra: Partial<CanvasElement> = {}) =>
  ({
    ...createText({ text: 'word '.repeat(words).trim(), x: 0, y: 0, width: 900 }),
    ...extra,
  }) as CanvasElement
const timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] }
const slide = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  id: 'a',
  timeline,
  elements,
  ...extra,
})
const deck = (pages: Page[], extra: Partial<ArtboardDocument> = {}): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages,
  ...extra,
})
const planned = (doc: ArtboardDocument) => planVideo(doc, { perPage: 5000, holds: true })
const holdsOf = (page: Page, extra?: Partial<ArtboardDocument>) =>
  planned(deck([page], extra)).pages[0]!.holds!.map((h) => h.ms)

describe('how long a pause point holds', () => {
  it('it holds for the time to read what came since the pause point before', () => {
    const page = slide([
      say(4),
      say(8, { animation: at(1200) }),
      say(400, { time: { start: 2000 } }),
    ])
    expect(planned(deck([page])).pages[0]!.holds).toEqual([
      { at: 1000, ms: 2500 },
      { at: 2000, ms: 3500 },
    ])
    // nothing new: a look; a page full of words: at most twelve seconds
    expect(holdsOf(slide([say(400)]))).toEqual([12_000, 1500])
  })

  it('a group comes with its children, and a text built by paragraph line by line', () => {
    const group = {
      id: 'g',
      type: 'group',
      children: [say(4)],
      animation: at(1000),
    } as unknown as CanvasElement
    expect(holdsOf(slide([group]))).toEqual([1500, 2500])
    const lines = say(0, {
      text: 'one two\none two three four',
      animation: at(0, { params: { paragraph: 0 } }),
      animations: [at(1500, { params: { paragraph: 1 } })],
    } as Partial<CanvasElement>)
    expect(holdsOf(slide([lines]))).toEqual([2000, 2500])
  })

  it('an entrance synced to another element counts where it plays', () => {
    const first = createShape({ id: 'first', animation: at(0) })
    const later = createShape({ id: 'later', animation: at(1300, { order: 1 }) })
    const { at: _, ...synced } = at(0, { order: 2, sync: 'first' } as never)
    expect(holdsOf(slide([first, later, say(4, { animation: synced })]))).toEqual([2500, 1500])
  })

  it('the recorded talk says how long it stood there, and a slide with Advance after its time', () => {
    const slides = [{ page: 'a', at: 0, clicks: [1000, 4000, 5000] }]
    const page = slide([say(4)], { advanceAfter: 700 })
    expect(holdsOf(page)).toEqual([700, 700])
    // the talk never went on from the second
    expect(holdsOf(page, { recording: { duration: 9000, slides } })).toEqual([3000, 700])
  })
})

describe('a video of a slide with pause points', () => {
  it('the picture holds just before what starts there, and what follows comes later', () => {
    const doc = deck([
      slide([say(4)]),
      { ...createPage(), transition: { effect: 'fade', duration: 400 } },
    ])
    const plan = planned(doc)
    // 2.5 s at the first, 1.5 s at the second
    expect(plan.pages.map((p) => [p.start, p.duration])).toEqual([
      [0, 7000],
      [7000, 5000],
    ])
    const local = (t: number) => videoAt(plan, t).local
    expect([local(990), local(3510), local(4510), local(6990)]).toEqual([
      990,
      1010,
      2000 - 1e-3,
      2990,
    ])
    for (const t of [1000, 2000, 3499]) expect(local(t)).toBe(1000 - 1e-3)
    // under the next page's transition its clock runs on
    expect(videoAt(plan, 7100).previous).toEqual({ index: 0, local: 3100 })
    expect(new Set(pageFrames(plan, 0, 10)).size).toBeLessThan(40)
  })

  it('a slide coming in by a transition over a pause point still comes in', () => {
    const doc = deck([
      createPage(),
      slide([], {
        timeline: { length: 1000, segments: [{ start: 0 }, { start: 100 }] },
        transition: { effect: 'fade', duration: 400 },
      }),
    ])
    const moment = videoAt(planned(doc), 5300)
    expect(moment.local).toBe(100 - 1e-3)
    expect(moment.transition?.local).toBe(300)
  })

  it('a pause point within a parallax push leaves nothing standing half travelled', () => {
    const push = (start: number) => {
      const page = slide([createShape({ id: 'near', depth: 1 })], {
        timeline: { length: 3000, segments: [{ start: 0 }, { start }] },
        transition: { effect: 'parallax-push', duration: 1000 },
      })
      return planned(deck([createPage(), page])).pages[1]!.timeline.camera?.length ?? 0
    }
    expect([push(500), push(1000)]).toEqual([0, 1])
  })

  it('without holds it plays straight through', () => {
    const plan = planVideo(deck([slide([say(4)])]), { perPage: 5000 })
    expect(plan.duration).toBe(3000)
    expect(plan.pages[0]).not.toHaveProperty('holds')
  })

  it('music plays on over a pause point, a clip stands still and a sound comes with its step', () => {
    const media = (id: string, kind: 'audio' | 'video') => ({
      ...createMedia({ kind, src: `blob:${id}`, mimeType: `${kind}/mp4` }),
      id,
    })
    const page = slide([
      { ...media('music', 'audio'), music: { name: 'Calm' }, animation: at(0, { effect: 'play' }) },
      { ...media('clip', 'video'), clip: { fadeIn: 100, fadeOut: 200 } },
      createShape({ animation: at(1000, { sound: 'pop' }) }),
    ])
    const doc = deck([page])
    const sounds = planAudio(doc, planned(doc))
    const of = (id: string) =>
      sounds
        .filter((s) => s.id === id)
        .map((s) => [s.start, s.duration, s.offset, s.fadeIn, s.fadeOut])
    // 1.5 s at each
    expect(of('music')).toEqual([[0, 6000, 0, 0, 0]])
    expect(of('clip')).toEqual([
      [0, 1000, 0, 100, 0],
      [2500, 1000, 1000, 0, 0],
      [5000, 1000, 2000, 0, 200],
    ])
    expect(sounds.find((s) => s.role === 'effect')!.start).toBe(2500)
  })
})
