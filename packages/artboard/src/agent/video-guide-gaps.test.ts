// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The keyframes reference, what a keyframes step shows before it starts, what `at` counts
// from, and setCaptionStyle's size unit (docs/spec/video.md, 5, Keyframes reference; 10).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { buildTimeline, pageContext } from '../animation/timeline'
import { sampleTimeline } from '../animation/sample'
import { artboardPlayer } from '../animation/player'
import { EASING_IDS, SHAPED_EASINGS } from '../animation/easing'
import { KEYFRAME_PROPS } from '../animation/effects/keyframes'
import { COLOUR_FIELDS } from '../animation/effects/keyframes-colour'
import { LINK_FIELDS } from '../animation/effects/keyframes-link'
import { CLIP_KINDS } from '../template-rules/composite-rules.mjs'
import { planVideo } from '../export/video/plan'
import { sampleAt } from '../export/video/scene'
import { splitLayers } from '../export/video/split'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { keyframesGuide } from './keyframes-guide'
import { artboardGuideTopics } from './tools'
import { registerVideoOps } from './video-ops'

const guide = keyframesGuide()

describe('the keyframes guide', () => {
  it('the keyframes guide names every field the parser keeps', () => {
    for (const field of [
      ...KEYFRAME_PROPS,
      ...CLIP_KINDS,
      ...Object.keys(COLOUR_FIELDS),
      'round',
      'offset',
      'ease',
    ])
      expect(guide, field).toMatch(new RegExp(`(^|\\W)${field}\\W`, 'm'))
  })

  it('the keyframes guide names params.link and its fields', () => {
    expect(guide).toMatch(/^- link: /m)
    for (const field of LINK_FIELDS) expect(guide, field).toMatch(new RegExp(`\\b${field}\\b`))
  })

  it('the keyframes guide names every param the effect reads', () => {
    // read from the effects' own source, so a new param cannot go unlisted
    const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8')
    const source =
      read('../animation/effects/keyframes.ts') + read('../animation/effects/keyframes-extras.ts')
    const params = new Set([...source.matchAll(/params\.(\w+)/g)].map((m) => m[1]!))
    expect([...params].sort()).toEqual([
      'add',
      'kf',
      'noise',
      'noiseHz',
      'noiseTurn',
      'origin',
      'seed',
    ])
    for (const p of params) expect(guide, p).toMatch(new RegExp(`(^|\\W)${p}\\W`, 'm'))
    // the path effect's own
    for (const [, p] of read('../animation/effects/path.ts').matchAll(/params\.(\w+)/g))
      expect(guide, p).toContain(`params.${p}`)
  })

  it('the keyframes guide names every easing id and shaped easing', () => {
    for (const id of EASING_IDS) expect(guide, id).toContain(`- ${id}:`)
    for (const name of Object.keys(SHAPED_EASINGS)) expect(guide, name).toContain(`${name}(`)
    expect(guide).toMatch(/cubic-bezier\(x1,y1,x2,y2\)/)
    expect(guide).toMatch(/steps\(n\)/)
  })

  it('the keyframes guide is an in-app topic and addAnimation points to it', () => {
    const topic = artboardGuideTopics().find((t) => t.name === 'keyframes')
    expect(topic?.text()).toBe(guide)
    const add = designOpCatalogBody().ops.find((o) => o.op === 'addAnimation')!
    expect(add.note).toMatch(/guide keyframes/)
  })
})

const docOf = (elements: CanvasElement[]) => {
  const page: Page = { ...createPage(), elements, advanceAfter: 5000 }
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    pages: [page],
  }
  return { doc, page, timeline: buildTimeline(page, pageContext(doc, page)) }
}

/** a shape timed from 500 ms with a keyframes step at 1500 ms: x 100 → 300, opacity 0.5 → 1 */
const KF = [
  { offset: 0, x: 100, opacity: 0.5 },
  { offset: 1, x: 300, opacity: 1 },
]
const moving = (over: Partial<ElementAnimation> = {}) =>
  createShape({
    id: 'a',
    time: { start: 500 },
    animation: {
      effect: 'keyframes',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      at: 1500,
      params: { kf: JSON.stringify(KF) },
      ...over,
    },
  })

describe('before a keyframes step and its at', () => {
  it('a keyframes step shows its first frame before its at, inside its element time', () => {
    const { timeline } = docOf([moving()])
    const at = (t: number) => sampleTimeline(timeline, t).get('a')!
    // outside its element time: not shown
    expect(at(400).visible).toBe(false)
    // inside it, before the step: the first keyframe
    expect([at(800).visible, at(800).x, at(800).opacity]).toEqual([true, 100, 0.5])
    // after the step: the last keyframe stays
    expect([at(3000).x, at(3000).opacity]).toEqual([300, 1])
  })

  it("at counts from the scene's start, not the element's", () => {
    const { timeline } = docOf([moving()])
    // at 1500 on the scene's clock: half way at 2000 (from the element's start it would be
    // 2000 + 500 and still at its first frame)
    const mid = sampleTimeline(timeline, 2000).get('a')!
    expect([mid.x, mid.opacity]).toEqual([200, 0.75])
  })

  it('the video export draws the first frame before the step, as the sampler', () => {
    const { doc, page } = docOf([moving()])
    const plan = planVideo(doc, { pages: [0], perPage: 5000 })
    const p = plan.pages[0]!
    const { meta } = splitLayers(page, 1920, 1080, p.timeline, p.clicks, true)
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'a')
    const op = (t: number) => sampleAt(plan, 0, { meta }, t).ops.find((o) => o.layer === layer)
    expect(op(400)).toBeUndefined()
    const before = op(800)!
    const start = op(1500)!
    expect(before.alpha).toBeCloseTo(0.5)
    expect(before.matrix).toEqual(start.matrix)
    expect(op(2000)!.matrix).not.toEqual(start.matrix)
  })
})

describe('the player before a keyframes step', () => {
  type Made = { el: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions }
  let made: Made[] = []
  beforeEach(() => {
    made = []
    Object.assign(HTMLElement.prototype, {
      animate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        made.push({ el: this, keyframes, options })
        return { cancel: vi.fn(), pause: vi.fn(), play: vi.fn(), currentTime: 0 }
      },
    })
  })
  afterEach(() => delete (HTMLElement.prototype as { animate?: unknown }).animate)

  it('the player holds a waiting keyframes step at its first frame', () => {
    const { timeline } = docOf([moving()])
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="a"></div>'
    const el = root.firstElementChild as HTMLElement
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    made = []
    player.seek(800)
    // the step's animation waits 700 ms with its first frame filled backwards
    const step = made.find((m) => m.el === el && m.keyframes.some((k) => k.translate))!
    expect(step.options.fill).toBe('both')
    expect(step.options.delay).toBe(700)
    expect(String(step.keyframes[0]!.translate)).toMatch(/^100px/)
    expect(Number(step.keyframes[0]!.opacity)).toBeCloseTo(0.5)
    expect(el.classList.contains('artboard-anim-hidden')).toBe(false)
  })
})

describe('setCaptionStyle size', () => {
  it('setCaptionStyle refuses a px size with the unit and an example', () => {
    registerVideoOps()
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    const r = applyDesignOps(doc, [{ op: 'setCaptionStyle', size: 50 }])
    if (!('failure' in r)) throw new Error('accepted')
    expect(r.failure.error).toMatch(/short side/)
    expect(r.failure.error).toMatch(/never px/)
    expect(r.failure.error).toMatch(/0\.046 is about 50 px on a 1080 px frame/)
    const ok = applyDesignOps(doc, [{ op: 'setCaptionStyle', size: 0.046 }])
    expect('failure' in ok).toBe(false)
    const op = designOpCatalogBody().ops.find((o) => o.op === 'setCaptionStyle')!
    expect(JSON.stringify(op.schema)).toMatch(/never px: 0\.046 is about 50 px/)
  })
})
