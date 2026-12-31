// SPDX-License-Identifier: Apache-2.0
// The pause points of a slide's timeline in a video (docs/spec/editors/design-animation.md,
// Animated presentations, Exports).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import { createMedia } from '../../media/media'
import { deckScenes } from '../../talk/scenes'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { compositionSounds } from '../hyperframes/sounds'
import { framesIn, mixWindow } from './audio-mix'
import { planAudio } from './audio-plan'
import { pageFrames, planPart, planVideo, videoAt } from './plan'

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
      [0, 1000, 0, 100, 200],
      [2500, 1000, 1000, 100, 200],
      [5000, 1000, 2000, 100, 200],
    ])
    expect(sounds.find((s) => s.role === 'effect')!.start).toBe(2500)
  })

  it("a clip's fade longer than the time to a pause point goes on after it", () => {
    const page = slide([
      {
        ...createMedia({ kind: 'audio', src: 'data:a', mimeType: 'audio/mpeg' }),
        id: 'clip',
        clip: { fadeIn: 1500, fadeOut: 1500 },
      },
      createShape({ animation: at(1000) }),
    ])
    const doc = deck([page])
    /** the level at `ms` of the video, of a source `length` ms long at full level */
    const heard = (length: number, plan = planned(doc), of = doc) => {
      const total = framesIn(plan.duration)
      const source = new Float32Array(framesIn(length)).fill(0.6)
      const [l] = mixWindow(planAudio(of, plan), new Map([['data:a', [source]]]), 0, total, total)
      return (ms: number) => l[framesIn(ms)]! / 0.6
    }
    // played 0 to 1000, 1000 to 2000 and 2000 to 3000 of the clip, 1.5 s still between them;
    // the deck made a video document holds it with a Pause and a Play
    const scenes = deckScenes(doc)!
    const filmed = planVideo(scenes, { perPage: 0 })
    for (const level of [heard(3000), heard(3000, filmed, scenes)])
      for (const [ms, gain] of [
        [500, 1 / 3],
        [999, 2 / 3],
        [1500, 0],
        [2500, 2 / 3],
        [3000, 1],
        [3499, 2 / 3],
        [5000, 2 / 3],
        [5500, 1 / 3],
      ] as const)
        expect(level(ms), `${ms} ms`).toBeCloseTo(gain, 2)
    // HyperFrames and Remotion hold it that way too, and know which part has which fade
    expect(
      compositionSounds(scenes, filmed).map((s) => [s.before ?? 0, s.duration, s.after ?? 0]),
    ).toEqual([
      [0, 1000, 2000],
      [1000, 1000, 1000],
      [2000, 1000, 0],
    ])
    // a source that ends in the second part fades to its own end
    expect(heard(1800)(3000)).toBeCloseTo(0.2, 2)
    // a video that starts within the fade goes on in it
    const whole = planVideo(doc, { perPage: 0 })
    expect(heard(3000, planPart(whole, { from: 750, to: 3000 }))(0)).toBeCloseTo(0.5, 2)
    // cut into a video for each segment, each goes on where the one before ended
    const parts = [0, 1000, 2000].map((from) =>
      heard(3000, planPart(whole, { from, to: from + 1000 })),
    )
    for (const [k, levels] of [
      [0, 1 / 3, 2 / 3],
      [2 / 3, 1, 2 / 3],
      [2 / 3, 1 / 3, 0],
    ].entries())
      for (const [n, ms] of [0, 500, 999].entries())
        expect(parts[k]!(ms), `part ${k}, ${ms} ms`).toBeCloseTo(levels[n]!, 2)
  })

  it('a clip that a Stop took back to its start fades in again', () => {
    const command = (ms: number, effect: 'play' | 'stop') => at(ms, { effect, duration: 0 })
    const page = slide([
      {
        ...createMedia({ kind: 'audio', src: 'data:a', mimeType: 'audio/mpeg' }),
        clip: { fadeIn: 1500 },
        animation: command(0, 'play'),
        animations: [command(1000, 'stop'), command(2000, 'play')],
      },
    ])
    const doc = deck([page])
    const sounds = planAudio(doc, planVideo(doc, { perPage: 0 }))
    expect(sounds.map((s) => [s.start, s.before ?? 0])).toEqual([
      [0, 0],
      [2000, 0],
    ])
  })
})

describe('a part of a slide as a video of its own', () => {
  it('its clock runs already as it starts, and its last picture is the one before the pause point', () => {
    const page = slide([say(3), say(3, { animation: at(1200) } as Partial<CanvasElement>)])
    const plan = planPart(planVideo(deck([page]), { perPage: 0 }), { from: 1000, to: 2000 })
    expect(plan.duration).toBe(1000)
    const frames = pageFrames(plan, 0, 10)
    expect(frames).toHaveLength(10)
    expect(frames[0]).toBe(1000)
    expect(frames.at(-1)).toBeCloseTo(2000, 1)
    expect(frames.at(-1)).toBeLessThan(2000)
  })

  it('a sound goes on where the part before left it, and one that is over is not heard again', () => {
    const clip = {
      ...createMedia({ kind: 'audio', src: 'data:audio/mpeg;base64,AA', mimeType: 'audio/mpeg' }),
      animation: { ...at(500), effect: 'play', duration: 0 },
    } as CanvasElement
    const whole = planVideo(deck([slide([clip])]), { perPage: 0 })
    const doc = deck([slide([clip])])
    expect(planAudio(doc, planPart(whole, { from: 0, to: 1000 }))).toMatchObject([
      { start: 500, duration: 500, offset: 0 },
    ])
    expect(planAudio(doc, planPart(whole, { from: 1000, to: 2000 }))).toMatchObject([
      { start: 0, duration: 1000, offset: 500 },
    ])
    const first = { ...clip, time: { start: 0, end: 900 } } as CanvasElement
    expect(planAudio(deck([slide([first])]), planPart(whole, { from: 1000, to: 2000 }))).toEqual([])
  })
})
