// SPDX-License-Identifier: Apache-2.0
// The cursorPath op (docs/spec/video.md, 6, Cursor path): the motion as the sampler plays it.
import { beforeAll, describe, expect, it } from 'vitest'
import { effectsOf } from '../animation/effects'
import { MAX_KEYFRAMES, parseKeyframes } from '../animation/effects/keyframes'
import { sampleTimeline } from '../animation/sample'
import { buildTimeline } from '../animation/timeline-build'
import { pageContext } from '../animation/timeline'
import type { ArtboardDocument, ElementAnimation, GroupElement } from '../types'
import { createDocument, createImage, createShape } from '../utils/factory'
import { moveEase, moveTime } from '../video/cursor-path'
import { applyDesignOps, designGuideTopics, designOpCatalogBody } from './design-ops'
import { HAND_POINTER_SRC } from './video-motion-guide'
import { registerVideoOps } from './video-ops'

beforeAll(() => registerVideoOps())

/** a 1920 × 1080 video with a 32 × 43 arrow pointer at (0, 0), in a camera group when asked */
function video(camera?: ElementAnimation): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ name: 'Demo', width: 1920, height: 1080 }),
    kind: 'video',
  }
  const page = doc.pages[0]!
  page.advanceAfter = 12000
  const cursor = Object.assign(createImage({ x: 0, y: 0, width: 32, height: 43 }), { id: 'cur' })
  if (camera) {
    const ui = Object.assign(createShape({ x: 0, y: 0, width: 1920, height: 1080 }), { id: 'ui' })
    const group: GroupElement = {
      id: 'cam',
      type: 'group',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      rotation: 0,
      opacity: 1,
      children: [ui, cursor],
      animation: camera,
    }
    page.elements = [group]
  } else page.elements = [cursor]
  return doc
}

function run(doc: ArtboardDocument, op: Record<string, unknown>) {
  const result = applyDesignOps(doc, [{ op: 'cursorPath', id: 'cur', ...op }])
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  const page = result.doc.pages[0]!
  const timeline = buildTimeline(page, pageContext(result.doc, page))
  return {
    doc: result.doc,
    record: result.records[0]!,
    at: (t: number) => sampleTimeline(timeline, t).get('cur')!,
  }
}

/** the tip on the page: the box's centre moved by x, y, the tip scaled about it */
const TIP = [0.146 * 32 - 16, 0.078 * 43 - 21.5]
const tipAt = (s: { x?: number; y?: number; scale?: number }) => [
  16 + (s.x ?? 0) + (s.scale ?? 1) * TIP[0]!,
  21.5 + (s.y ?? 0) + (s.scale ?? 1) * TIP[1]!,
]
const near = (a: number, b: number, tol = 1) => expect(Math.abs(a - b)).toBeLessThan(tol)

const TWO = [
  { x: 1600, y: 900, at: 1000 },
  { x: 800, y: 600, click: true },
]

describe('cursorPath', () => {
  it('lands the tip on each stop, not the picture corner', () => {
    const { at } = run(video(), { stops: TWO, tremor: 0 })
    const arrive = 1300 + moveTime(Math.hypot(800, 300))
    // settled, before the click
    const [x, y] = tipAt(at(arrive + 400))
    near(x, 800)
    near(y, 600)
    const [x0, y0] = tipAt(at(1300))
    expect([Math.round(x0), Math.round(y0)]).toEqual([1600, 900])
  })

  it('lands the tip on the page stop when the cursor sits in a moved group', () => {
    const doc = video({ effect: 'fade', duration: 1, delay: 0, trigger: 'auto', order: 0 })
    const cam = doc.pages[0]!.elements[0]! as GroupElement
    // the group's children are placed relative to its top-left corner
    Object.assign(cam, { x: 180, y: 90 })
    const { at } = run(doc, { stops: TWO, tremor: 0 })
    const arrive = 1300 + moveTime(Math.hypot(800, 300))
    const [x, y] = tipAt(at(arrive + 400))
    near(180 + x, 800)
    near(90 + y, 600)
  })

  it('lands the tip on the page stop inside a camera group with an oversize ground', () => {
    const doc: ArtboardDocument = {
      ...createDocument({ name: 'Demo', width: 1920, height: 1080 }),
      kind: 'video',
    }
    doc.pages[0]!.advanceAfter = 6000
    const built = applyDesignOps(doc, [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'ground', x: -240, y: -140, width: 2400, height: 1360 },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'image', id: 'cur', x: 1500, y: 800, width: 32, height: 43 },
      },
      { op: 'groupElements', ids: ['ground', 'cur'], id: 'cam' },
    ])
    if ('failure' in built) throw new Error(JSON.stringify(built.failure))
    // the group starts at the ground's corner; its children are placed from there
    expect(built.doc.pages[0]!.elements[0]).toMatchObject({ x: -240, y: -140 })
    const { at } = run(built.doc, {
      stops: [
        { x: 1500 + TIP[0]! + 16, y: 800 + TIP[1]! + 21.5, at: 500 },
        { x: 960, y: 540, at: 1500, hold: 800 },
      ],
      tremor: 0,
    })
    const [x, y] = tipAt(at(2000))
    near(1500 + x, 960)
    near(800 + y, 540)
  })

  it('bends each arc off the chord at mid-move', () => {
    const { at } = run(video(), { stops: TWO, tremor: 0 })
    const dur = moveTime(Math.hypot(800, 300))
    // the time the eased progress is one half: the arc's middle
    let lo = 0
    let hi = 1
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2
      if (moveEase(m) < 0.5) lo = m
      else hi = m
    }
    const [x, y] = tipAt(at(1300 + lo * dur))
    // distance from the chord (1600, 900) → (800, 600)
    const d = Math.hypot(800, 300)
    const off = Math.abs((x - 1600) * -300 - (y - 900) * -800) / d
    // a quadratic arc passes bend / 2 of the distance off the chord at its middle
    expect(off / d).toBeGreaterThan(0.075)
    expect(off / d).toBeLessThan(0.095)
  })

  it('overshoots 5-7 px along the approach and settles within 0.35 s', () => {
    const { at } = run(video(), { stops: TWO, tremor: 0 })
    const arrive = 1300 + moveTime(Math.hypot(800, 300))
    const [x, y] = tipAt(at(arrive))
    const past = Math.hypot(x - 800, y - 600)
    expect(past).toBeGreaterThanOrEqual(5)
    expect(past).toBeLessThanOrEqual(7.5)
    // past the stop: further along the way it came (left and up)
    expect(x).toBeLessThan(800)
    const [sx, sy] = tipAt(at(arrive + 350))
    expect(Math.hypot(sx - 800, sy - 600)).toBeLessThan(1)
  })

  it('dips the scale to 0.85 at 90 ms into a click and comes back', () => {
    const { at, record } = run(video(), { stops: TWO, tremor: 0 })
    const click = (record as { clicks: number[] }).clicks[0]!
    expect(click).toBe(Math.round(1300 + moveTime(Math.hypot(800, 300)) + 60))
    expect(at(click - 5).scale ?? 1).toBeCloseTo(1, 2)
    expect(at(click + 90).scale).toBeCloseTo(0.85, 2)
    expect(at(click + 400).scale ?? 1).toBeGreaterThan(0.99)
  })

  it('fades in before the first move and out after the last action, and hides in a long rest', () => {
    const stops = [
      { x: 1600, y: 900, at: 1000 },
      { x: 800, y: 600 },
      { x: 900, y: 700, at: 7000 },
    ]
    const { at } = run(video(), { stops, tremor: 0 })
    // the steps are played as the sampler resamples them (60 fps)
    expect(at(990).opacity).toBe(0)
    expect(at(1150).opacity).toBeGreaterThan(0.2)
    expect(at(1150).opacity).toBeLessThan(0.8)
    expect(at(1300).opacity).toBeGreaterThan(0.98)
    expect(at(1600).opacity).toBeGreaterThan(0.97)
    // arrives at 1300 + its move; the rest to the move at 7000 - move is long: hidden
    expect(at(4000).opacity).toBeLessThan(0.02)
    const back = 7000 - moveTime(Math.hypot(100, 100))
    expect(at(back - 310).opacity).toBeLessThan(0.02)
    expect(at(back).opacity).toBeGreaterThan(0.98)
    // the last stop rests 400 ms, then fades out over 300 ms
    expect(at(7000).opacity).toBeGreaterThan(0.98)
    expect(at(7400).opacity).toBeGreaterThan(0.98)
    expect(at(7710).opacity).toBeLessThan(0.02)
  })

  it('a cursor window longer than 4 s plays from keys at most 1/60 s apart', () => {
    const stops = [
      { x: 1600, y: 900, at: 1000 },
      { x: 800, y: 600 },
      { x: 1200, y: 800, at: 4000, click: true },
      { x: 600, y: 500, at: 5600 },
    ]
    const { doc } = run(video(), { stops, tremor: 0 })
    const page = doc.pages[0]!
    const timeline = buildTimeline(page, pageContext(doc, page))
    const move = timeline.auto.find((s) => s.id === 'cur' && !s.add)!
    expect(move.duration).toBeGreaterThan(4500)
    const gaps = move.kf!.slice(1).map((k, i) => (k.o - move.kf![i]!.o) * move.duration)
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1000 / 60 + 1e-6)
  })

  it('an appear stop shows it at a new place after a hidden gap', () => {
    const stops = [
      { x: 1600, y: 900, at: 1000 },
      { x: 800, y: 600 },
      { x: 1700, y: 760, at: 6000, appear: true },
      { x: 1500, y: 580, click: true },
    ]
    const { at } = run(video(), { stops, tremor: 0 })
    expect(at(5000).opacity).toBeLessThan(0.03)
    // it fades in at the new place, then moves on to the next stop
    expect(at(6300).opacity).toBeGreaterThan(0.98)
    const [x, y] = tipAt(at(6200))
    expect([Math.round(x), Math.round(y)]).toEqual([1700, 760])
  })

  it('counter-scales by zoom^-0.57 inside a 2x camera: about 35 % larger', () => {
    const camera: ElementAnimation = {
      effect: 'keyframes',
      trigger: 'auto',
      order: 0,
      delay: 0,
      at: 0,
      duration: 1000,
      params: {
        kf: JSON.stringify([
          { offset: 0, scale: 1 },
          { offset: 1, scale: 2 },
        ]),
      },
    }
    const { at } = run(video(camera), {
      stops: [
        { x: 960, y: 540, at: 2000 },
        { x: 1000, y: 600, hold: 2000 },
      ],
      tremor: 0,
    })
    expect(at(3000).scale).toBeCloseTo(2 ** -0.57, 2)
    // on screen: 2 × 2^-0.57 ≈ 1.35
    expect(2 * at(3000).scale!).toBeCloseTo(1.35, 1)
    // its tip still lands on the stop as laid out
    const [x, y] = tipAt(at(3500))
    expect([Math.round(x), Math.round(y)]).toEqual([1000, 600])
  })

  it('takes the hand pointer tip from its picture', () => {
    const doc = video()
    Object.assign(doc.pages[0]!.elements[0]!, { src: HAND_POINTER_SRC })
    const { doc: out } = run(doc, { stops: TWO, tremor: 0 })
    expect(effectsOf(out.pages[0]!.elements[0]!)[0]!.params!.origin).toBe('43.8 7')
  })

  it('writes at most 64 keyframes, even for many stops', () => {
    const stops = Array.from({ length: 32 }, (_, i) => ({
      x: 200 + ((i * 397) % 1500),
      y: 150 + ((i * 251) % 800),
      ...(i % 3 === 0 ? { click: true } : {}),
    }))
    const { doc } = run(video(), { stops })
    const [move] = effectsOf(doc.pages[0]!.elements[0]!)
    expect(parseKeyframes(move!.params!.kf).length).toBeLessThanOrEqual(MAX_KEYFRAMES)
    expect(JSON.parse(String(move!.params!.kf)).length).toBeLessThanOrEqual(MAX_KEYFRAMES)
  })

  it('replaces the steps it wrote before and keeps the others', () => {
    const doc = video()
    const fade: ElementAnimation = {
      effect: 'pulse',
      trigger: 'loop',
      order: 0,
      delay: 0,
      duration: 800,
    }
    doc.pages[0]!.elements[0]!.animation = fade
    const once = run(doc, { stops: TWO }).doc
    expect(effectsOf(once.pages[0]!.elements[0]!).map((a) => a.params?.cursorPath)).toEqual([
      undefined,
      'move',
      'tremor',
    ])
    const twice = run(once, { stops: [TWO[0]!, { x: 300, y: 300 }] }).doc
    const effects = effectsOf(twice.pages[0]!.elements[0]!)
    expect(effects.map((a) => a.params?.cursorPath)).toEqual([undefined, 'move', 'tremor'])
    expect(effects[0]).toEqual(fade)
  })

  it('is deterministic and adds about 1 px of seeded tremor', () => {
    const a = run(video(), { stops: TWO, seed: 7 })
    const b = run(video(), { stops: TWO, seed: 7 })
    expect(a.doc.pages[0]!.elements[0]!).toEqual(b.doc.pages[0]!.elements[0]!)
    const still = run(video(), { stops: TWO, tremor: 0 })
    const drift = [3000, 3100, 3200].map((t) =>
      Math.hypot((a.at(t).x ?? 0) - (still.at(t).x ?? 0), (a.at(t).y ?? 0) - (still.at(t).y ?? 0)),
    )
    expect(Math.max(...drift)).toBeGreaterThan(0.05)
    expect(Math.max(...drift)).toBeLessThan(1.6)
  })

  it('refuses an arrival before the stop before is reached and a camera it is not in', () => {
    const early = applyDesignOps(video(), [
      {
        op: 'cursorPath',
        id: 'cur',
        stops: [
          { x: 0, y: 0, at: 2000 },
          { x: 500, y: 0, at: 1000 },
        ],
      },
    ])
    expect(early).toMatchObject({ failure: { reason: 'out_of_range' } })
    const doc = video()
    doc.pages[0]!.elements.push(Object.assign(createShape({}), { id: 'other' }))
    expect(
      applyDesignOps(doc, [{ op: 'cursorPath', id: 'cur', camera: 'other', stops: TWO }]),
    ).toHaveProperty('failure')
  })

  it('the video catalog and guide list cursorPath with its notes', () => {
    const body = designOpCatalogBody()
    expect(body.groups.find((g) => g.name === 'video')!.ops).toContain('cursorPath')
    const guide = designGuideTopics().find((t) => t.name === 'video')!
    expect(guide.text()).toContain('params.cursorPath')
  })
})
