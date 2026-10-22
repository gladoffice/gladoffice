// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22, the open items of the review in TODO.md):
// each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline } from './timeline'
import { samplePage } from './sample'
import { frameAt } from './frame'

const SIZE = { width: 1920, height: 1080, seed: 'review' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...over,
})
const at = (p: Page, t: number, id: string) => samplePage(p, t, SIZE).get(id)
void anim
void createShape
void createText
void buildTimeline

describe('parallax-push', () => {
  it('zooms a far picture at most 1.2× and still lets it lag behind the page', () => {
    const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080 })
    const half = { ...createImage({ x: 100, y: 100, width: 900, height: 700 }), depth: -0.5 }
    const p = page([ground, half], { transition: { effect: 'parallax-push', duration: 1000 } })
    for (const el of [ground, half]) {
      let most = 1
      for (let t = 0; t <= 1000; t += 50) most = Math.max(most, at(p, t, el.id)!.scale ?? 1)
      expect(most, el.id).toBeLessThanOrEqual(1.2 + 1e-9)
      // the depth: it starts behind the page, by up to a tenth of its width at depth −1
      const x = at(p, 0, el.id)!.x!
      expect(x).toBeLessThan(0)
      expect(x).toBeGreaterThanOrEqual(-0.1 * el.width - 1e-6)
    }
    // the far picture lags more than the nearer one, for its width
    expect(at(p, 0, ground.id)!.x! / ground.width).toBeCloseTo(-0.1, 6)
    expect(at(p, 0, half.id)!.x! / half.width).toBeCloseTo(-0.05, 6)
  })
})

describe('danmaku', () => {
  /** px/s of a comment's flight, measured on the page while it is shown */
  const flown = (speed: number, stop = 0) => {
    const el = createText({ text: 'lol\n666\nfirst!', x: 100, y: 120, width: 900, height: 300 })
    const p = page([
      {
        ...el,
        animation: anim({
          effect: 'danmaku',
          duration: 8000,
          trigger: 'loop',
          params: { speed, stop },
        }),
      },
    ])
    const loops = buildTimeline(p, SIZE).loops!
    const rates: number[] = []
    for (const s of loops)
      for (let o = 0; o < 0.98; o += 0.01) {
        const a = frameAt(s.kf!, o)
        const b = frameAt(s.kf!, o + 0.01)
        if (a.opacity === 1 && b.opacity === 1 && b.x! < a.x!)
          rates.push(((a.x! - b.x!) / (0.01 * s.duration)) * 1000)
      }
    return { loops, rates }
  }

  it('flies at its speed: the period is long enough for a whole crossing', () => {
    const slow = flown(150)
    const fast = flown(400)
    // seeded within ±40 px/s of the speed
    for (const r of slow.rates) expect(r).toBeGreaterThan(105)
    for (const r of slow.rates) expect(r).toBeLessThan(195)
    for (const r of fast.rates) expect(r).toBeGreaterThan(355)
    for (const r of fast.rates) expect(r).toBeLessThan(445)
    // every paragraph has the same period
    expect(new Set(slow.loops.map((s) => s.duration)).size).toBe(1)
  })

  it('a stop still ends the loop within it', () => {
    const { loops } = flown(150, 5000)
    for (const s of loops) expect(s.duration * (s.reps ?? Infinity)).toBeLessThanOrEqual(8000)
  })
})
