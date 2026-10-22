// SPDX-License-Identifier: Apache-2.0
// Scroll reveal (docs/spec/motion.md, 6.1 and 9.7): each element once, a section as a unit.
import { describe, expect, it } from 'vitest'
import { createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline } from './timeline'
import { revealPlan } from './reveal'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'rise',
  duration: 560,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), height: 3000, elements })
const SIZE = { width: 1440, height: 3000, seed: '' }

describe('scroll reveal', () => {
  it('scroll reveal plays each element once when it enters the viewport', () => {
    const hero = {
      ...createShape({ x: 0, y: 0, width: 1440, height: 800 }),
      role: 'section' as const,
    }
    const band = {
      ...createShape({ x: 0, y: 800, width: 1440, height: 900 }),
      role: 'section' as const,
    }
    const title = { ...createText({ y: 100 }), animation: fx({ order: 0 }) }
    const lede = { ...createText({ y: 300 }), animation: fx({ order: 1, delay: 900 }) }
    const card1 = { ...createShape({ y: 900 }), animation: fx({ order: 2, delay: 200 }) }
    const card2 = {
      ...createShape({ y: 900 }),
      animation: fx({ order: 3, delay: 300 }),
      animations: [fx({ effect: 'pulse', order: 4, delay: 100 })],
    }
    const card3 = { ...createShape({ y: 900 }), animation: fx({ order: 5, delay: 400 }) }
    const p = page([hero, band, title, lede, card1, card2, card3])
    const plan = revealPlan(p, buildTimeline(p, SIZE))
    // one item per element, its steps in order, the first with no delay of its own
    expect(plan.map((it) => it.steps.map((s) => s.effect))).toEqual([
      ['rise'],
      ['rise'],
      ['rise'],
      ['rise', 'pulse'],
      ['rise'],
    ])
    expect(plan.every((it) => it.steps[0]!.delay === 0)).toBe(true)
    // the hero's lede waits at most 400 ms; the band starts again from its first card
    expect(plan.map((it) => [it.section, it.at])).toEqual([
      [0, 0],
      [0, 400],
      [1, 0],
      [1, 300],
      // 300 + 400 = 700 ms: within the section's 1.2 s with its 560 ms
      [1, 640],
    ])
    expect(plan[0]).toMatchObject({ top: 100, bottom: 100 + title.height })
  })

  it('a page without sections reveals what shares a screen together, in order', () => {
    // a hero without a section element: title, lede and picture in the first screen
    const title = { ...createText({ y: 100 }), animation: fx({ order: 0 }) }
    const lede = { ...createText({ y: 300 }), animation: fx({ order: 1, delay: 200 }) }
    const pic = { ...createShape({ y: 400, height: 300 }), animation: fx({ order: 2, delay: 200 }) }
    const far = { ...createText({ y: 2000 }), animation: fx({ order: 3, delay: 200 }) }
    const p = page([title, lede, pic, far])
    const plan = revealPlan(p, buildTimeline(p, SIZE), SIZE.width)
    expect(plan.map((it) => it.at)).toEqual([0, 200, 400, 0])
    expect(new Set(plan.slice(0, 3).map((it) => it.section)).size).toBe(1)
    expect(plan[3]!.section).not.toBe(plan[0]!.section)
  })

  it('an element outside every section reveals on its own', () => {
    const a = { ...createText({ y: 100 }), animation: fx() }
    const b = { ...createText({ y: 2000 }), animation: fx({ order: 1, delay: 300 }) }
    const plan = revealPlan(page([a, b]), buildTimeline(page([a, b]), SIZE))
    expect(plan.map((it) => it.at)).toEqual([0, 0])
    expect(new Set(plan.map((it) => it.section)).size).toBe(2)
  })
})
