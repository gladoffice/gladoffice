// SPDX-License-Identifier: Apache-2.0
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { EFFECTS } from './effects/index'
import { buildTimeline, compileEffect } from './timeline'

const SIZE = { width: 1920, height: 1080, seed: 'review' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })

describe('the timeline', () => {
  it('a stepped effect of no duration compiles to finite keyframe offsets', () => {
    const el = createShape({ x: 100, y: 100, width: 200, height: 100 })
    for (const effect of Object.values(EFFECTS).filter((e) => e.fps)) {
      const out = compileEffect({ effect: effect.id, duration: 0 }, el, SIZE)
      for (const f of out.kf ?? []) expect(Number.isFinite(f.o), effect.id).toBe(true)
    }
  })
})
