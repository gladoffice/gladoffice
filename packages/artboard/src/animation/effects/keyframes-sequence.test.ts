// SPDX-License-Identifier: Apache-2.0
// Keyframes steps in sequence on one element (docs/spec/motion/custom-motion-extras.md, 12.12):
// a later step that only moves fields an earlier step already moved waits at the earlier
// step's frames, never at its own first frame, until it starts.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { artboardPlayer } from '../player'
import { samplePage } from '../sample'
import { buildTimeline } from '../timeline'
import { applyDesignOps } from '../../agent/design-ops'
import type { Keyframe } from './keyframes'

const CTX = { width: 1920, height: 1080, seed: 'seq' }
const step = (at: number, kf: Keyframe[], order = 0): ElementAnimation => ({
  effect: 'keyframes',
  trigger: 'auto',
  order,
  delay: 0,
  at,
  duration: 1000,
  params: { kf: JSON.stringify(kf) },
})
const page = (...steps: ElementAnimation[]): Page => ({
  ...createPage(),
  advanceAfter: 6000,
  elements: [
    { ...createShape({ x: 0, y: 0, width: 100, height: 100 }), id: 'a', animations: steps },
  ],
})
const at = (p: Page, t: number) => samplePage(p, t, CTX).get('a')!

describe('keyframes steps in sequence', () => {
  it('a later step on the same field does not override an earlier one before it starts', () => {
    const p = page(
      step(1000, [
        { offset: 0, y: 0 },
        { offset: 1, y: 100 },
      ]),
      step(3000, [
        { offset: 0, y: 100 },
        { offset: 1, y: 0 },
      ]),
    )
    expect(at(p, 1500).y).toBeCloseTo(50, 0)
    expect(at(p, 2500).y).toBeCloseTo(100, 0)
    expect(at(p, 3500).y).toBeCloseTo(50, 0)
    expect(at(p, 4500).y).toBeCloseTo(0, 0)
  })

  it('a later step that also moves a new field still shows its first frame before it starts', () => {
    const p = page(
      step(1000, [
        { offset: 0, y: 0 },
        { offset: 1, y: 100 },
      ]),
      step(3000, [
        { offset: 0, y: 100, opacity: 0.5 },
        { offset: 1, y: 0, opacity: 1 },
      ]),
    )
    // as CSS fill-mode both: its first frame from the start (the op warns, design check names it)
    expect(at(p, 1500).y).toBeCloseTo(100, 0)
    expect(at(p, 1500).opacity).toBeCloseTo(0.5, 2)
  })

  describe('in the player', () => {
    let made: { keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] = []
    beforeEach(() => {
      Object.assign(HTMLElement.prototype, {
        animate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
          made.push({ keyframes, options })
          return { cancel: vi.fn(), pause: vi.fn(), play: vi.fn(), currentTime: 0 }
        },
      })
    })
    afterEach(() => delete (HTMLElement.prototype as { animate?: unknown }).animate)

    it('the player fills a step in sequence forwards only', () => {
      const p = page(
        step(1000, [
          { offset: 0, y: 0 },
          { offset: 1, y: 100 },
        ]),
        step(3000, [
          { offset: 0, y: 100 },
          { offset: 1, y: 0 },
        ]),
      )
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="a"></div>'
      const player = artboardPlayer(root, buildTimeline(p, CTX))
      player.reset()
      void player.playAuto()
      made = []
      player.seek(1500)
      const fills = made.map((m) => m.options.fill)
      expect(fills).toEqual(['both', 'forwards'])
    })
  })

  it('addAnimation warns when a step would show its first frame over an earlier step', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    doc.pages[0] = page()
    const kf = (list: Keyframe[]) => ({ kf: JSON.stringify(list) })
    const add = (at: number, list: Keyframe[]) => ({
      op: 'addAnimation',
      id: 'a',
      effect: 'keyframes',
      trigger: 'auto',
      at,
      duration: 1000,
      params: kf(list),
    })
    const ok = applyDesignOps(doc, [
      add(1000, [
        { offset: 0, y: 0 },
        { offset: 1, y: 100 },
      ]),
      add(3000, [
        { offset: 0, y: 100 },
        { offset: 1, y: 0 },
      ]),
    ])
    if ('failure' in ok) throw new Error(JSON.stringify(ok.failure))
    expect(ok.records.flatMap((r) => r.warnings ?? [])).toEqual([])
    const clash = applyDesignOps(doc, [
      add(1000, [
        { offset: 0, y: 0 },
        { offset: 1, y: 100 },
      ]),
      add(3000, [
        { offset: 0, y: 100, opacity: 0.5 },
        { offset: 1, y: 0, opacity: 1 },
      ]),
    ])
    if ('failure' in clash) throw new Error(JSON.stringify(clash.failure))
    const warnings = clash.records.flatMap((r) => r.warnings ?? [])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/moves y like an earlier step and also opacity/)
    expect(warnings[0]).toMatch(/shows its first frame over the earlier step/)
  })
})
