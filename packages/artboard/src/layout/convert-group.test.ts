// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement } from '../types'
import { convertGroup } from './convert'
import { estimateTextHeight } from './cut'
import type { MeasureText } from './resolve'

const measure: MeasureText = (el, w, s) => estimateTextHeight(el, w, s)
const text = (id: string, x: number, y: number, more: object = {}): CanvasElement =>
  ({
    id,
    type: 'text',
    x,
    y,
    width: 300,
    height: 30,
    rotation: 0,
    opacity: 1,
    text: 'Words here',
    role: 'body',
    fontSize: 18,
    lineHeight: 1.2,
    ...more,
  }) as never
const group = (id: string, children: CanvasElement[]): GroupElement =>
  ({
    id,
    type: 'group',
    x: 400,
    y: 500,
    width: 340,
    height: 140,
    rotation: 0,
    opacity: 1,
    children,
  }) as never

const ids = (els: CanvasElement[], to: string[] = []): string[] => {
  for (const e of els) {
    to.push(e.id)
    if (e.type === 'group') ids(e.children, to)
  }
  return to
}
const numbers = (o: unknown): number[] =>
  typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(numbers) : []

describe('convertGroup', () => {
  it('a group turned to auto layout on a right-to-left page stores the mirror of its left-to-right twin', () => {
    // the same texts drawn mirrored: their insets from the start edge are the same numbers
    const ltr = convertGroup(
      group('g', [text('a', 20, 20, { width: 260 }), text('b', 0, 80, { width: 200 })]),
      measure,
    )
    const rtl = convertGroup(
      group('g', [
        text('a', 60, 20, { width: 260, align: 'right' }),
        text('b', 140, 80, { width: 200, align: 'right' }),
      ]),
      measure,
      { rtl: true },
    )
    const spacing = (g: GroupElement): unknown[] => [
      g.autoLayout?.padding,
      ...g.children.flatMap((c) => [c.layout?.margin, ...(c.type === 'group' ? spacing(c) : [])]),
    ]
    expect(spacing(rtl)).toEqual(spacing(ltr))
    const xs = (g: GroupElement, w: number): number[] =>
      g.children.flatMap((c) => [
        Math.round(w === 0 ? c.x : w - c.x - c.width),
        ...(c.type === 'group' ? xs(c, w && c.width) : []),
      ])
    expect(xs(rtl, 340)).toEqual(xs(ltr, 0))
  })

  it('keeps hidden children, out of the flow where they were drawn', () => {
    const out = convertGroup(
      group('g', [text('shown', 20, 20), text('ghost', 20, 80, { hidden: true })]),
      measure,
    )
    expect(ids(out.children)).toContain('ghost')
    const ghost = out.children.find((c) => c.id === 'ghost')!
    expect(ghost).toMatchObject({ hidden: true, x: 20, y: 80, layout: { absolute: true } })
  })

  it('a hive turned to auto layout is a hive no more', () => {
    const hive = {
      ...group('g', [text('a', 20, 20), text('b', 20, 80)]),
      honeycomb: { columns: 2, gap: 8 },
    }
    expect(convertGroup(hive, measure).honeycomb).toBeUndefined()
    const allHidden = {
      ...group('g', [text('a', 20, 20, { hidden: true })]),
      honeycomb: { columns: 2, gap: 8 },
    }
    expect(convertGroup(allHidden, measure).honeycomb).toBeUndefined()
  })

  it('gives a group whose children are all hidden finite geometry', () => {
    const out = convertGroup(
      group('g', [text('a', 20, 20, { hidden: true }), text('b', 20, 80, { hidden: true })]),
      measure,
    )
    expect(ids(out.children).sort()).toEqual(['a', 'b'])
    expect(numbers(out).every(Number.isFinite)).toBe(true)
    expect([out.x, out.y, out.width, out.height]).toEqual([400, 500, 340, 140])
  })

  it('never reuses an id when auto layout is turned off and on again', () => {
    const g = group('repeat', [text('a', 20, 20), text('b', 20, 80), text('c', 20, 100)])
    const once = convertGroup(g, measure)
    const off = { ...once } as GroupElement
    delete off.autoLayout
    const twice = convertGroup(off, measure)
    const all = ids(twice.children)
    expect(new Set(all).size).toBe(all.length)
  })

  it('an app group gets no website breakpoint overrides', () => {
    const g = group('card', [
      text('title', 20, 20, { fontSize: 40, role: 'title', height: 50 }),
      text('body', 20, 80),
    ])
    const out = convertGroup(g, measure, { kind: 'app', designWidth: 390 })
    // no website tablet/phone typography, no phone overrides at all (an app has no phone)
    expect(JSON.stringify(out)).not.toContain('"phone"')
    expect(JSON.stringify(out)).not.toContain('"fontSize":2')
    expect(JSON.stringify(out)).not.toContain('"fontSize":3')
  })
})

describe('convertGroup, nested', () => {
  it('keeps a hidden grandchild', () => {
    const inner = {
      ...group('inner', [text('x', 0, 0), text('ghost2', 0, 40, { hidden: true })]),
      x: 20,
      y: 20,
      width: 300,
      height: 80,
    } as GroupElement
    const out = convertGroup(group('g', [inner, text('y', 20, 110)]), measure)
    expect(ids(out.children)).toContain('ghost2')
  })
})
