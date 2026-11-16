// SPDX-License-Identifier: Apache-2.0
// Nothing of an element shows in the video export before its first entrance starts, also
// when the player draws its layer (docs/spec/motion.md, 9.36).
import { describe, expect, it } from 'vitest'
import type {
  AnimationEffect,
  ArtboardDocument,
  ElementAnimation,
  GroupElement,
  Page,
  Template,
} from '../../types'
import {
  createDocument,
  createPage,
  createShape,
  createText,
  docFromTemplate,
} from '../../utils/factory'
import routeSync from '../../utils/fixtures/route-sync-template.json'
import { pageTexts, planVideo } from './plan'
import { frameScene } from './scene'
import { glyphStep, sampledStep, splitLayers } from './split'

const step = (effect: AnimationEffect, over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect,
  duration: 800,
  delay: 600,
  trigger: 'auto',
  order: 0,
  ...over,
})

/** the layer of element `id` in each frame from 0 to 2 s: drawn or not, and how */
function frames(el: Page['elements'][number]) {
  const pages: Page[] = [{ ...createPage(), elements: [el] }]
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    pages,
  }
  pages[0]!.advanceAfter = 2000
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  const meta = splitLayers(pages[0]!, 1920, 1080, p.timeline, p.clicks, true).meta
  const input = { meta, texts: pageTexts(pages[0]!) }
  const layer = meta.layers.findIndex((l) => l.chain.at(-1) === el.id)
  expect(layer).toBeGreaterThanOrEqual(0)
  return (t: number) => frameScene(plan, t, () => input)[0]!.ops.find((o) => o.layer === layer)
}

describe('before an entrance starts', () => {
  it('decode shows nothing before its step starts', () => {
    const at = frames(
      Object.assign(createText({ id: 'label', text: 'Oslo and Lisbon', width: 800, height: 60 }), {
        animation: step('decode'),
      }),
    )
    for (let t = 0; t < 600; t += 1000 / 30) expect(at(t), `${t} ms`).toBeUndefined()
    // while it plays the player draws it, and afterwards it stays
    expect(at(700)).toBeDefined()
    expect(at(1900)).toBeDefined()
  })

  const segmented: [AnimationEffect, Partial<ElementAnimation>][] = [
    ['flip-board', {}],
    ['odometer', {}],
    ['typewriter', {}],
    ['text-rise', { split: 'grapheme' }],
    ['text-pop', { split: 'grapheme' }],
    ['text-blur', { split: 'word' }],
    ['letters-converge', { split: 'grapheme' }],
    ['text-rise', { split: 'line' }],
  ]
  it.each(segmented)('%s (%o) shows nothing before its step starts', (effect, over) => {
    const at = frames(
      Object.assign(createText({ id: 'title', text: 'Since 2019', width: 800, height: 120 }), {
        animation: step(effect, over),
      }),
    )
    for (let t = 0; t < 600; t += 1000 / 30) {
      const op = at(t)
      // a layer drawn from its picture may be there at no opacity; the player's never
      if (op) expect(op.sample === undefined && op.alpha === 0, `${t} ms`).toBe(true)
    }
    expect(at(1900)).toBeDefined()
  })

  it('word swap draws nothing before its start', () => {
    const at = frames(
      Object.assign(createText({ id: 'slot', text: 'Stories', width: 800, height: 120 }), {
        animation: step('word-swap', { duration: 1200, params: { words: 'Ideas|Brands' } }),
      }),
    )
    for (let t = 0; t < 600; t += 1000 / 30) expect(at(t), `${t} ms`).toBeUndefined()
    // the player draws each frame while it plays, and the text stays afterwards
    expect(at(700)?.sample).toBe(700)
    expect(at(1900)).toBeDefined()
  })

  it('word swap is drawn by the player frame by frame in the video export', () => {
    const el = Object.assign(createText({ id: 'slot', text: 'Stories' }), {
      animation: step('word-swap', { params: { words: 'Ideas', split: 'grapheme' } }),
    })
    const pages: Page[] = [{ ...createPage(), elements: [el] }]
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages,
    }
    const p = planVideo(doc, { pages: [0], perPage: 2000 }).pages[0]!
    const s = p.timeline.auto[0]!
    // segments with their own keyframes and the words' copies: never cut from glyph pictures
    expect(s.seg?.sw?.[0]?.x).toBe('Ideas')
    expect(glyphStep(s)).toBe(false)
    expect(sampledStep(s, undefined, (id) => id === 'slot')).toBe(true)
  })

  it('a round-capped draw-on is not drawn before it starts', () => {
    const line = Object.assign(
      createShape({ id: 'line', x: 100, y: 100, width: 600, height: 20 }),
      {
        path: 'M0 50 L100 50',
        fill: 'transparent',
        stroke: '#00aa55',
        strokeWidth: 14,
        strokeCap: 'round',
        animation: step('draw-on'),
      },
    )
    const at = frames(line as never)
    for (let t = 0; t < 600; t += 1000 / 30) expect(at(t), `${t} ms`).toBeUndefined()
    // stroked by the compositor (stroke-draw.ts), which draws nothing at draw 0 either
    expect(at(900)?.vector).toBeDefined()
  })

  it('a second entrance still waits at its first frame, drawn by the player', () => {
    const at = frames(
      Object.assign(createText({ id: 'again', text: 'Twice', width: 400, height: 80 }), {
        animation: step('fade', { delay: 0, duration: 300 }),
        animations: [step('decode', { order: 1, delay: 600 })],
      }),
    )
    // in after the fade; the decode waits from its first frame from 300 ms to its start
    expect(at(500)?.sample).toBe(600)
  })
})

describe('before a synced entrance (docs/spec/motion.md, 9.7 Sync)', () => {
  it('a node synced to a route-draw draws nothing in the video before the head reaches it', () => {
    // made from a template, as a video document is: new ids
    const doc = docFromTemplate(routeSync as unknown as Template)
    const page = doc.pages[0]!
    const plan = planVideo(doc, { pages: [0], perPage: 5000 })
    const p = plan.pages[0]!
    const meta = splitLayers(page, 1920, 1080, p.timeline, p.clicks, true).meta
    const input = { meta, texts: pageTexts(page) }
    const group = page.elements[0] as GroupElement
    const points = group.children.filter((c) => c.animation?.sync)
    let at = 0
    const start = new Map<string, number>()
    for (const s of p.timeline.auto) start.set(s.id, (at += s.delay))
    for (const pt of points) {
      const layer = meta.layers.findIndex((l) => l.chain.at(-1) === pt.id)
      expect(layer, pt.id).toBeGreaterThanOrEqual(0)
      const op = (t: number) =>
        frameScene(plan, t, () => input)[0]!.ops.find((o) => o.layer === layer)
      const from = start.get(pt.id)!
      // the line starts at 984 ms; no point is there while the head has not reached it
      expect(from, pt.id).toBeGreaterThan(1000)
      for (const t of [0, 1000, from - 20]) expect(op(t), `${pt.id} at ${t} ms`).toBeUndefined()
      expect(op(from + 200), `${pt.id} playing`).toBeDefined()
    }
  })
})
