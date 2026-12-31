// SPDX-License-Identifier: Apache-2.0
// The video document (docs/spec/video.md, 1).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page, Template } from '../types'
import { createDocument, createPage, createShape, docFromTemplate } from '../utils/factory'
import { buildTimeline, pageContext, type Step } from '../animation/timeline'
import { sampleTimeline } from '../animation/sample'
import { reduceTimeline } from '../animation/reduce'
import { motionCategory } from '../animation/catalogue'
import { modeForKind } from '../animation/auto'
import { readGlad, writeGlad } from '../export/glad-package'
import { planVideo } from '../export/video/plan'
import { sampleAt } from '../export/video/scene'
import { splitLayers } from '../export/video/split'
import { editorTemplates } from '../components/library/scope'
import { resizePresets } from '../data/presets'
import { docKindFor } from '../utils/pages'
import {
  SCENE_DEFAULT,
  clampSceneLength,
  clampTime,
  elementShown,
  followVideoEnd,
  isVideo,
  sanitizeAudio,
  sceneLength,
  validAudioClip,
  validTime,
  videoLength,
  VIDEO_MAX,
} from './model'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const page = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...extra,
})

const docOf = (kind: ArtboardDocument['kind'], pages: Page[]): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind,
  pages,
})

/** each automatic step's start on the page's clock */
const starts = (steps: Step[]) => {
  let at = 0
  return steps.map((s) => ({ id: s.id, at: (at += s.delay) }))
}

describe('scene lengths', () => {
  it('a scene lasts its length exactly and a scene without one lasts five seconds', () => {
    // a long animation is cut at the scene's end; a click step does not hold it either
    const long = createShape({ animation: fx({ duration: 8000 }) })
    const click = createShape({ animation: fx({ trigger: 'click', order: 1 }) })
    const video = docOf('video', [page([long, click], { advanceAfter: 3000 }), page([])])
    const plan = planVideo(video, { pages: [0, 1], perPage: 2000 })
    expect(plan.pages.map((p) => [p.start, p.duration])).toEqual([
      [0, 3000],
      [3000, SCENE_DEFAULT],
    ])
    expect(plan.duration).toBe(8000)
    expect(plan.pages[0]!.clicks).toEqual([])
    // the same pages in a design keep the show's rule
    const design = planVideo({ ...video, kind: 'design' }, { pages: [0, 1], perPage: 2000 })
    expect(design.pages[0]!.duration).toBeGreaterThan(3000)
  })

  it('scene lengths stay between half a second and ten minutes; a video at most 30 minutes', () => {
    expect(sceneLength({})).toBe(5000)
    expect(sceneLength({ advanceAfter: 100 })).toBe(500)
    expect(sceneLength({ advanceAfter: 9e9 })).toBe(600_000)
    expect(clampSceneLength(Number.NaN)).toBe(5000)
    const many = Array.from({ length: 4 }, () => page([], { advanceAfter: 600_000 }))
    expect(videoLength({ pages: many })).toBe(VIDEO_MAX)
    expect(videoLength({ pages: [page([]), page([], { hidden: true })] })).toBe(5000)
  })
})

describe('element times', () => {
  it('an element outside its time is not in the frame', () => {
    const timed = createShape({ time: { start: 1000, end: 2000 } })
    const still = createShape()
    const scene = page([still, timed], { advanceAfter: 3000 })
    const doc = docOf('video', [scene])
    const plan = planVideo(doc, { pages: [0], perPage: 3000 })
    const p = plan.pages[0]!
    const { meta } = splitLayers(scene, 1920, 1080, p.timeline, p.clicks)
    const input = { meta }
    const drawn = (local: number) =>
      sampleAt(plan, 0, input, local).ops.map((op) => meta.layers[op.layer]!.chain)
    const has = (local: number) => drawn(local).some((chain) => chain.includes(timed.id))
    expect([has(0), has(999), has(1000), has(1999), has(2000), has(2900)]).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ])
    // the untimed element is drawn throughout
    expect(drawn(500).length).toBeGreaterThan(0)
    expect(elementShown(timed, 1500)).toBe(true)
    expect(elementShown(timed, 2000)).toBe(false)
    expect(elementShown(still, 0)).toBe(true)
  })

  it("an element's entrance counts from its start", () => {
    const first = createShape({ animation: fx({ duration: 500 }) })
    const timed = createShape({
      time: { start: 2000 },
      animation: fx({ order: 1, delay: 300, duration: 500 }),
    })
    const after = createShape({ animation: fx({ order: 2, delay: 300 }) })
    const scene = page([first, timed, after])
    const timeline = buildTimeline(scene, pageContext(docOf('video', [scene]), scene))
    const at = new Map(starts(timeline.auto).map((s) => [s.id, s.at]))
    // the timed element's entrance plays 2000 ms later; the others keep their starts
    expect(at.get(first.id)).toBe(0)
    expect(at.get(timed.id)).toBe(2300)
    expect(at.get(after.id)).toBe(600)
    const st = (t: number) => sampleTimeline(timeline, t).get(timed.id)!
    expect(st(2200).visible).toBe(false)
    expect(st(2400).visible).toBe(true)
    // a group's time holds for its children
    const child = createShape({ animation: fx() })
    const group = {
      ...createShape(),
      type: 'group',
      children: [child],
      time: { start: 1000 },
    } as unknown as CanvasElement
    const grouped = page([group])
    const g = buildTimeline(grouped, pageContext(docOf('video', [grouped]), grouped))
    expect(starts(g.auto)).toEqual([{ id: child.id, at: 1000 }])
  })

  it('a reduced-motion show still hides an element outside its time', () => {
    const timed = createShape({ time: { start: 1000, end: 2000 }, animation: fx() })
    const moving = { ...createShape(), depth: 1 } as CanvasElement
    const scene = page([timed, moving], { advanceAfter: 3000, camera: { move: 'drift' } })
    const full = buildTimeline(scene, pageContext(docOf('video', [scene]), scene))
    const time = full.camera!.filter((s) => s.effect === 'time')
    expect(time.map((s) => s.id)).toEqual([timed.id, timed.id])
    expect(full.camera!.some((s) => s.effect !== 'time')).toBe(true)
    for (const level of ['reduced', 'off'] as const) {
      const reduced = reduceTimeline(full, level)
      // the camera's own moves are off; the element's time plays as it is
      expect(reduced.camera).toEqual(time)
    }
  })

  it('the other kinds ignore element times', () => {
    const timed = createShape({ time: { start: 2000, end: 2500 }, animation: fx({ delay: 100 }) })
    for (const kind of ['design', 'deck', 'site', 'app', undefined] as const) {
      const scene = page([timed])
      const timeline = buildTimeline(scene, pageContext(docOf(kind, [scene]), scene))
      expect(starts(timeline.auto)).toEqual([{ id: timed.id, at: 100 }])
      expect(timeline.times).toBeUndefined()
      expect(sampleTimeline(timeline, 3000).get(timed.id)!.visible).toBe(true)
    }
  })

  it('a click step plays as an automatic step in a video', () => {
    const a = createShape({ animation: fx({ duration: 400 }) })
    const b = createShape({ animation: fx({ trigger: 'click', order: 1, delay: 200 }) })
    const c = createShape({ animation: fx({ order: 2, delay: 100 }) })
    const scene = page([a, b, c])
    const video = buildTimeline(scene, pageContext(docOf('video', [scene]), scene))
    expect(video.clicks).toEqual([])
    expect(starts(video.auto)).toEqual([
      { id: a.id, at: 0 },
      { id: b.id, at: 200 },
      { id: c.id, at: 300 },
    ])
    const design = buildTimeline(scene, pageContext(docOf('design', [scene]), scene))
    expect(design.clicks).toHaveLength(1)
  })

  it('a file keeps a time window shorter than 100 ms', () => {
    // the editor's own edits keep 100 ms; a file's 70 ms counter step is kept, not dropped
    expect(validTime({ start: 400, end: 470 })).toBe(true)
    expect(validTime({ end: 1 })).toBe(true)
  })

  it('element times are checked and fitted to their scene', () => {
    expect(validTime({ start: 0, end: 100 })).toBe(true)
    expect(validTime({ end: 500 })).toBe(true)
    expect(validTime({ start: 400, end: 400 })).toBe(false)
    expect(validTime({ start: 400, end: 300 })).toBe(false)
    expect(validTime({ start: -1 })).toBe(false)
    expect(validTime({ start: 1, other: 2 })).toBe(false)
    expect(validTime('soon')).toBe(false)
    expect(clampTime({ start: 0, end: 5000 }, 5000)).toBeUndefined()
    expect(clampTime({ start: 4950 }, 5000)).toEqual({ start: 4900 })
    expect(clampTime({ start: 1000, end: 1020 }, 5000)).toEqual({ start: 1000, end: 1100 })
    expect(clampTime({ end: 9000 }, 5000)).toBeUndefined()
  })
})

describe('audio clips', () => {
  const clip = {
    id: 'c1',
    track: 'music',
    src: 'data:audio/mpeg;base64,AAAA',
    name: 'Theme',
    start: 0,
    duration: 4000,
  }

  it('a clip is a built-in sound or audio bytes, on one of the three lanes', () => {
    expect(validAudioClip(clip)).toBe(true)
    expect(validAudioClip({ ...clip, track: 'drums' })).toBe(false)
    expect(validAudioClip({ ...clip, src: 'https://example.com/a.mp3' })).toBe(false)
    expect(validAudioClip({ ...clip, src: 'data:video/mp4;base64,AAAA' })).toBe(false)
    expect(validAudioClip({ ...clip, duration: 0 })).toBe(false)
    expect(validAudioClip({ ...clip, volume: 1.5 })).toBe(false)
    expect(validAudioClip({ ...clip, loop: 'yes' })).toBe(false)
    expect(validAudioClip({ ...clip, offset: 200, fadeIn: 100, fadeOut: 300, loop: true })).toBe(
      true,
    )
  })

  it('the reader keeps duck false on a music clip and drops it from another lane', async () => {
    const doc = docOf('video', [createPage()])
    doc.audio = [
      { ...clip, track: 'music', src: 'chime', duck: false },
      { ...clip, track: 'voice', src: 'chime', id: 'voice', duck: false },
    ]
    const read = await readGlad(await writeGlad(doc))
    expect(read.audio![0]!.duck).toBe(false)
    expect(read.audio![1]).not.toHaveProperty('duck')
  })

  it('a file keeps its well-formed clips, at most 10,000 (a guard against corrupt files)', () => {
    const many = Array.from({ length: 10_005 }, (_, i) => ({ ...clip, id: `c${i}` }))
    expect(sanitizeAudio(many.slice(0, 411))).toHaveLength(411)
    expect(sanitizeAudio(many)).toHaveLength(10_000)
    expect(sanitizeAudio([{ ...clip, start: -5 }])).toBeUndefined()
    expect(sanitizeAudio('none')).toBeUndefined()
  })
})

describe('music follows the video end', () => {
  /** a video of scenes `lengths` long with `audio` clips */
  const withScenes = (lengths: number[], audio: ArtboardDocument['audio']): ArtboardDocument => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    doc.pages = lengths.map((ms) => ({ ...createPage(), advanceAfter: ms }))
    return { ...doc, audio }
  }
  const music = (id: string, start: number, duration: number, more = {}) => ({
    id,
    track: 'music' as const,
    src: 'data:audio/mpeg;base64,AAAA',
    name: id,
    start,
    duration,
    ...more,
  })

  it('music that ended with the video follows it when the video gets longer or shorter', () => {
    const before = withScenes(
      [5000],
      [music('loop', 1000, 4000, { loop: true, fadeOut: 1000 }), music('once', 0, 5000)],
    )
    // a scene added: the looped clip grows to the new end; the other, not looped, stays
    const longer = followVideoEnd(before, { ...before, pages: [...before.pages, createPage()] })
    expect(longer.audio!.map((c) => [c.id, c.start, c.duration])).toEqual([
      ['loop', 1000, 9000],
      ['once', 0, 5000],
    ])
    // the scene made 3 s: both are cut at 3 s, the fade kept within the clip
    const shorter = followVideoEnd(before, {
      ...before,
      pages: [{ ...before.pages[0]!, advanceAfter: 3000 }],
    })
    expect(shorter.audio!.map((c) => [c.id, c.duration, c.fadeOut])).toEqual([
      ['loop', 2000, 1000],
      ['once', 3000, undefined],
    ])
    // nothing about the length changed: the same document
    const same = { ...before, name: 'x' }
    expect(followVideoEnd(before, same)).toBe(same)
  })

  it("other clips keep their times when the video's length changes", () => {
    const before = withScenes(
      [5000],
      [
        music('early', 0, 2000, { loop: true }),
        { ...music('sfx', 3000, 2000), track: 'sfx' as const, src: 'pop', loop: true },
      ],
    )
    const after = followVideoEnd(before, { ...before, pages: [...before.pages, createPage()] })
    expect(after.audio).toEqual(before.audio)
  })
})

describe('the video kind', () => {
  const template = (category: string): Template =>
    ({
      id: `t-${category}`,
      name: category,
      category,
      tags: [],
      width: 1080,
      height: 1920,
      palette: [],
      pages: [page([])],
    }) as Template

  it('a video template opens as a video document', () => {
    for (const category of ['video', 'mobile-video', 'social-story']) {
      expect(docKindFor(category)).toBe('video')
      expect(isVideo(docFromTemplate(template(category)))).toBe(true)
    }
    expect(docFromTemplate(template('poster')).kind).toBe('design')
  })

  it("a video document's Animate category and auto-animate mode are video", () => {
    const doc = docOf('video', [page([])])
    expect(motionCategory(doc)).toBe('video')
    expect(motionCategory(doc, 'poster')).toBe('video')
    expect(modeForKind('video')).toBe('video')
  })

  it('a video lists the video templates and the presentations, a design none of them', () => {
    const all = ['poster', 'presentation', 'social-story', 'website', 'video'].map((c) => ({
      category: c,
    }))
    expect(editorTemplates(all, 'video').map((m) => m.category)).toEqual([
      'presentation',
      'social-story',
      'video',
    ])
    expect(editorTemplates(all, 'design').map((m) => m.category)).toEqual(['poster'])
  })

  it('resize offers a video the video sizes', () => {
    expect(resizePresets('video').map((p) => `${p.width}×${p.height}`)).toEqual([
      '1920×1080',
      '1080×1080',
      '1080×1350',
      '1440×1080',
      '2560×1080',
    ])
    expect(resizePresets('design').some((p) => p.category === 'video')).toBe(false)
  })
})
