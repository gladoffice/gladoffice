// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, GroupElement } from '../types'
import { createPage, createShape, createText } from '../utils/factory'
import { buildTimeline } from './timeline'

const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]) => ({ ...createPage(), elements })

describe('buildTimeline', () => {
  it('returns empty groups for a page without animations', () => {
    expect(buildTimeline(page([createText(), createShape()]))).toEqual({ auto: [], clicks: [] })
  })

  it('sorts by order, keeping array order for equal orders', () => {
    const a = createText({ animation: anim({ order: 2 }) })
    const b = createText({ animation: anim({ order: 1 }) })
    const c = createText({ animation: anim({ order: 1 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.auto.map((s) => s.id)).toEqual([b.id, c.id, a.id])
  })

  it('click elements sharing an order are revealed by the same click', () => {
    const a = createText({ animation: anim({ trigger: 'click', order: 1 }) })
    const b = createText({ animation: anim({ trigger: 'click', order: 2 }) })
    const c = createText({ animation: anim({ trigger: 'click', order: 1, delay: 150 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.clicks.map((g) => g.map((s) => s.id))).toEqual([[a.id, c.id], [b.id]])
  })

  it('splits auto steps from click steps, one click per order', () => {
    const a = createText({ animation: anim({ trigger: 'click', order: 3 }) })
    const b = createText({
      animation: anim({ order: 1, effect: 'zoom', duration: 700, delay: 100 }),
    })
    const c = createText({ animation: anim({ trigger: 'click', order: 2 }) })
    const t = buildTimeline(page([a, b, c]))
    expect(t.auto).toEqual([{ id: b.id, effect: 'zoom', duration: 700, delay: 100 }])
    expect(t.clicks.map((g) => g.map((s) => s.id))).toEqual([[c.id], [a.id]])
  })

  it('includes animated children of groups, and the group itself', () => {
    const child = createText({ animation: anim({ order: 2 }) })
    const group: GroupElement = {
      ...createShape(),
      type: 'group',
      children: [child],
      animation: anim({ order: 1 }),
    } as unknown as GroupElement
    const t = buildTimeline(page([group]))
    expect(t.auto.map((s) => s.id)).toEqual([group.id, child.id])
  })

  it('skips hidden elements', () => {
    const t = buildTimeline(page([createText({ hidden: true, animation: anim() })]))
    expect(t.auto).toEqual([])
  })
})

describe('several effects on one element', () => {
  it("an element's effects play in order: entrance, emphasis, exit", () => {
    const a = createText({
      animation: anim({ effect: 'fade', order: 0 }),
      animations: [
        anim({ effect: 'pulse', trigger: 'click', order: 1 }),
        anim({ effect: 'fade-out', trigger: 'click', order: 2 }),
      ],
    })
    const t = buildTimeline(page([a]))
    expect(t.auto.map((s) => s.effect)).toEqual(['fade'])
    expect(t.clicks.map((c) => c.map((s) => [s.id, s.effect]))).toEqual([
      [[a.id, 'pulse']],
      [[a.id, 'fade-out']],
    ])
  })
})
