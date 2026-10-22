// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22, TODO.md "动效审查未修的问题"):
// each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline } from './timeline'
import { samplePage } from './sample'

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
