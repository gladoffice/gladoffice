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

  it('a synced By Paragraph build keeps its paragraphs one after the other', () => {
    const lead = createShape({ animation: anim({ duration: 600, delay: 300, order: 1 }) })
    const text = createText({
      text: 'One\nTwo\nThree',
      animation: anim({ duration: 400, byParagraph: true, sync: lead.id, delay: 100 }),
    })
    const t = buildTimeline(page([text, lead]), SIZE)
    let at = 0
    const starts = t.auto.map((s) => [s.id, s.paragraph, (at += s.delay)])
    // unsynced: paragraph 0 at 100, the lead at 400 (ends 1000), paragraphs 1 and 2 at
    // 1000 and 1400. Synced, paragraph 0 starts with the lead plus its delay (500) and
    // the later paragraphs move with it (+400), still one after the other.
    expect(starts).toEqual([
      [lead.id, undefined, 400],
      [text.id, 0, 500],
      [text.id, 1, 1400],
      [text.id, 2, 1800],
    ])
  })
})
