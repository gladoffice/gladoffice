// SPDX-License-Identifier: Apache-2.0
// Linked values (docs/spec/motion/custom-motion-extras.md, 12.10).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { createPage, createShape } from '../utils/factory'
import { keyframesParam, type Keyframe } from './effects/keyframes'
import { frameAt } from './frame'
import { parseLinks } from './effects/keyframes-link'
import { sampleTimeline } from './sample'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'link' }
const kf = (
  list: Keyframe[],
  params: Record<string, unknown> = {},
  over = {},
): ElementAnimation => ({
  effect: 'keyframes',
  duration: 4000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  params: { kf: keyframesParam(list), ...params },
  ...over,
})
const el = (id: string, animations: ElementAnimation[], x = 0): CanvasElement =>
  ({ ...createShape({ x, y: 0, width: 100, height: 100 }), id, animations }) as CanvasElement
const page = (...elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const SPIN = kf([
  { offset: 0, rotate: 0 },
  { offset: 1, rotate: 360 },
])
const link = (spec: object) => ({ link: JSON.stringify(spec) })
const at = (p: Page, t: number, id: string) => sampleTimeline(buildTimeline(p, CTX), t).get(id)!

describe('linked values', () => {
  it('a linked rotate follows its source times the ratio (gears at −2)', () => {
    const p = page(
      el('gearA', [SPIN]),
      el(
        'gearB',
        [kf([{ offset: 0 }], link({ rotate: { from: 'gearA.rotate', ratio: -2 } }))],
        200,
      ),
    )
    for (const t of [0, 1000, 2500, 4000]) {
      const a = at(p, t, 'gearA').rotate!
      expect(at(p, t, 'gearB').rotate).toBeCloseTo(-2 * a, 2)
    }
    expect(at(p, 1000, 'gearB').rotate).toBeCloseTo(-180, 1)
    // its own keyframes keep the fields it does not link
    expect(parseLinks('{"rotate":{"from":"gear.A.rotate"}}')).toEqual([
      { field: 'rotate', id: 'gear.A', from: 'rotate', ratio: 1, offset: 0 },
    ])
  })

  it('a link with an offset', () => {
    // eyes follow the card's x, half as far, 10 px to the right; the step starts later
    const card = el('card', [
      kf([
        { offset: 0, x: 0 },
        { offset: 1, x: 400 },
      ]),
    ])
    const eyes = el('eyes', [
      kf(
        [
          { offset: 0, y: 5 },
          { offset: 1, y: 5 },
        ],
        link({ x: { from: 'card.x', ratio: 0.5, offset: 10 } }),
        { delay: 1000, duration: 2000 },
      ),
    ])
    const p = page(card, eyes)
    const t = buildTimeline(p, CTX)
    const eyesStep = t.auto.find((s) => s.id === 'eyes')!
    expect(eyesStep.kf![0]!.x).toBeCloseTo(0.5 * 100 + 10, 1)
    expect(at(p, 2000, 'eyes').x).toBeCloseTo(0.5 * 200 + 10, 1)
    expect(at(p, 2000, 'eyes').y).toBeCloseTo(5, 3)
  })

  it('links are deterministic', () => {
    const p = () =>
      page(
        el('a', [SPIN]),
        el('b', [kf([{ offset: 0 }], link({ rotate: { from: 'a.rotate', ratio: 0.5 } }))]),
      )
    expect(JSON.stringify(buildTimeline(p(), CTX))).toBe(JSON.stringify(buildTimeline(p(), CTX)))
  })

  it('a chained, self or unknown link is ignored', () => {
    const own = [
      { offset: 0, rotate: 10 },
      { offset: 1, rotate: 10 },
    ]
    const p = page(
      el('a', [SPIN]),
      el('b', [kf(own, link({ rotate: { from: 'a.rotate', ratio: -1 } }))]),
      // reads b, itself linked: one level only
      el('c', [kf(own, link({ rotate: { from: 'b.rotate' } }))]),
      el('d', [kf(own, link({ rotate: { from: 'd.rotate' } }))]),
      el('e', [kf(own, link({ rotate: { from: 'nobody.rotate' }, x: { from: 'a.colour' } }))]),
    )
    for (const id of ['c', 'd', 'e']) expect(at(p, 1000, id).rotate, id).toBeCloseTo(10, 3)
    expect(at(p, 1000, 'b').rotate).toBeCloseTo(-90, 1)
  })

  it('the player and the sampler play the linked numbers', () => {
    const p = page(
      el('gearA', [SPIN]),
      el('gearB', [kf([{ offset: 0 }], link({ rotate: { from: 'gearA.rotate', ratio: -2 } }))]),
    )
    const t = buildTimeline(p, CTX)
    const b = t.auto.find((s) => s.id === 'gearB')!
    // the player plays the compiled keyframes as written (player.ts css)
    for (const q of [0, 0.25, 0.6, 1])
      expect(frameAt(b.kf!, q).rotate).toBeCloseTo(
        sampleTimeline(t, q * 4000).get('gearB')!.rotate!,
        3,
      )
  })
})
