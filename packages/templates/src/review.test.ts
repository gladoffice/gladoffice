// SPDX-License-Identifier: MIT
// Fixes from the motion code review (2026-10-22): each test pins one bug that was found.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyPlan, choreograph, everyEffect } from '@gladoffice/artboard/animation/choreograph'
import { samplePage } from '@gladoffice/artboard/animation/sample'
import { buildTimeline } from '@gladoffice/artboard/animation/timeline'
import type { CanvasElement } from '@gladoffice/artboard/types'
import { loadMotionContext, writePlanV2 } from '../tools/auto-animate-core.mjs'

describe('the auto-animate v2 writer', () => {
  it('takes away neighbouring members, the first ones included, and writes valid JSON', () => {
    const text =
      '{"pages":[{"elements":[{"animation":{"effect":"fade"}, "animations":[],"id":"a"},' +
      '{"id":"b",\n  "animation": {"effect":"fade"},\n  "animations": []}]}]}'
    const plan = {
      level: 'none',
      pages: [{ index: 0, elements: new Map(), cleared: ['a', 'b'], depth: new Map() }],
    }
    const out: string = writePlanV2(text, plan)
    expect(JSON.parse(out)).toEqual({ pages: [{ elements: [{ id: 'a' }, { id: 'b' }] }] })
  })
})

// Second review pass (2026-10-22, the open items of the review in TODO.md)
describe('a route deck (8.2)', () => {
  const t = JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        '..',
        'templates',
        'presentation-kilimanjaro-charity-climb-tl022.json',
      ),
      'utf8',
    ),
  )
  const plan = choreograph(t, { ...loadMotionContext(), registered: everyEffect })
  const doc = applyPlan(t, plan)
  const page = doc.pages[2]!
  const ctx = { width: t.width ?? 1920, height: t.height ?? 1080, seed: 'tmpl' }
  const starts = () => {
    let at = 0
    return new Map(buildTimeline(page, ctx).auto.map((s) => [s.id, (at += s.delay)]))
  }
  const centre = (id: string) => {
    const find = (els: CanvasElement[], dx: number, dy: number): CanvasElement | undefined => {
      for (const el of els) {
        if (el.id === id) return { ...el, x: el.x + dx, y: el.y + dy }
        const inner = el.type === 'group' ? find(el.children, dx + el.x, dy + el.y) : undefined
        if (inner) return inner
      }
      return undefined
    }
    const el = find(page.elements, 0, 0)!
    return { x: el.x + el.width / 2, y: el.y + el.height / 2 }
  }

  it("writes sync on the nodes, so each pops when the eased line's head reaches it", () => {
    const route = 'climbing-route'
    const at = starts()
    const start = centre('day-ring-0')
    for (let k = 0; k < 7; k++) {
      const ring = `day-ring-${k}`
      const a = page.elements
        .flatMap(function all(e: CanvasElement): CanvasElement[] {
          return [e, ...(e.type === 'group' ? e.children.flatMap(all) : [])]
        })
        .find((e: CanvasElement) => e.id === ring)!.animation!
      expect(a.sync, ring).toBe(route)
      // the follower rides the head: when the ring starts, the head is at the ring
      // (the follower is gone once the line is drawn: the last ring is read just before)
      const t = Math.min(at.get(ring)!, at.get(route)! + 2599)
      const head = samplePage(page, t, ctx).get(`${route}@follower`)!
      const c = centre(ring)
      expect(Math.hypot(start.x + head.x! - c.x, start.y + head.y! - c.y), ring).toBeLessThan(60)
    }
  })
})

describe('hover, loop and scroll effects (7.10)', () => {
  const hover = { effect: 'hover-lift', duration: 160, delay: 0, trigger: 'hover', order: 3 }
  const rise = { effect: 'rise', duration: 560, delay: 0, trigger: 'auto', order: 0 }
  const plan = {
    level: 'full',
    motion: { family: 'f', palette: {}, version: 3 },
    pages: [
      {
        index: 0,
        elements: new Map([
          ['a', [hover]],
          ['b', [rise, hover]],
        ]),
        cleared: [],
        depth: new Map(),
      },
    ],
  }
  const text = '{"pages":[{"elements":[{"id":"a","animation":{"effect":"fade"}},{"id":"b"}]}]}'

  it('are written in animations: an element with only a hover has no animation', () => {
    const out = JSON.parse(writePlanV2(text, plan))
    const [a, b] = out.pages[0].elements
    expect(a.animation).toBeUndefined()
    expect(a.animations).toEqual([hover])
    expect(b.animation).toEqual(rise)
    expect(b.animations).toEqual([hover])
    const applied = applyPlan(JSON.parse(text), plan as never)
    const [x, y] = applied.pages[0]!.elements as CanvasElement[]
    expect(x!.animation).toBeUndefined()
    expect(x!.animations).toEqual([hover])
    expect(y!.animation).toEqual(rise)
  })
})
