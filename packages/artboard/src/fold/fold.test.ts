// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import { pxPerInch } from '../utils/pages'
import { resizeDocument } from '../utils/resize'
import type { PageFold } from '../types-fold'
import { foldProblem } from './check'
import { foldAfter, foldDocument, foldLayout, layoutFold, type FoldLayout } from './fold'

const MM = 96 / 25.4
const A4 = [297 * MM, 210 * MM] as const
const lay = (fold: PageFold, rtl = false) => layoutFold(fold, ...A4, MM, rtl)
const mm = (layout: FoldLayout, key: 'x' | 'y' | 'width' | 'height') =>
  layout.panels.map((p) => Math.round((p[key] / MM) * 100) / 100)
const names = (layout: FoldLayout) =>
  layout.panels.map((p) => p.name + (p.number ?? '') + (p.turned ? '~' : ''))

describe('folded leaflets (docs/spec/leaflets.md)', () => {
  it('an A4 roll fold is 97, 100 and 100 mm, mirrored inside', () => {
    const out = lay({ type: 'roll' })
    expect(mm(out, 'width')).toEqual([97, 100, 100])
    expect(names(out)).toEqual(['flap', 'back', 'cover'])
    expect(out.lines.map((l) => Math.round(l.pos / MM))).toEqual([97, 197])
    const inside = lay({ type: 'roll', side: 'inside' })
    expect(mm(inside, 'width')).toEqual([100, 100, 97])
    expect(names(inside)).toEqual(['inside1', 'inside2', 'inside3'])
  })

  it('a folded file that names no kind is a design, at its paper size', () => {
    const doc = createDocument({ width: 1123, height: 794 })
    delete doc.kind
    doc.pages.push({ ...doc.pages[0]!, id: 'inside' })
    expect(pxPerInch(doc)).toBe(144)
    doc.pages[0]!.fold = { type: 'z' }
    expect(pxPerInch(doc)).toBe(96)
  })

  it('the flaps of a gate fold meet', () => {
    const [left, middle, right] = mm(lay({ type: 'gate' }), 'width') as [number, number, number]
    expect(left).toBe(right)
    expect(middle / 2 - left).toBeCloseTo(1, 1)
    expect(left + middle + right).toBeCloseTo(297, 1)
  })

  it('a gate fold names the halves of the cover by where they close', () => {
    expect(names(lay({ type: 'gate' }))).toEqual(['cover-right', 'back', 'cover-left'])
    // right to left the panels run from the right edge, which still closes over the left half
    expect(names(lay({ type: 'gate' }, true))).toEqual(['cover-left', 'back', 'cover-right'])
    expect(names(lay({ type: 'gate', direction: 'horizontal' }))).toEqual([
      'cover-bottom',
      'back',
      'cover-top',
    ])
  })

  it("a Z fold's back cover is on the inside, a four-panel accordion's on the outside", () => {
    expect(names(lay({ type: 'half' }))).toEqual(['back', 'cover'])
    expect(names(lay({ type: 'z' }))).toEqual(['outside1', 'outside2', 'cover'])
    expect(names(lay({ type: 'z', side: 'inside' }))).toEqual(['inside1', 'inside2', 'back'])
    expect(names(lay({ type: 'accordion' }))).toEqual(['back', 'outside2', 'outside3', 'cover'])
    const five = names(lay({ type: 'accordion', panels: [1, 1, 1, 1, 1], side: 'inside' }))
    expect(five).toEqual(['inside1', 'inside2', 'inside3', 'inside4', 'back'])
  })

  it('the opening row of a cross fold is upside down', () => {
    const cross = lay({ type: 'cross' })
    expect(names(cross)).toEqual(['opening2~', 'opening1~', 'back', 'cover'])
    expect(cross.lines.map((l) => l.orient)).toEqual(['v', 'h'])
    expect(mm(cross, 'height')).toEqual([105, 105, 105, 105])
    const map = lay({ type: 'cross', panels: [1, 1, 1] })
    expect(names(map)).toEqual(['back~', 'opening2~', 'opening1~', 'outside1', 'outside2', 'cover'])
  })

  it('horizontal folds stack the panels', () => {
    const roll = lay({ type: 'roll', direction: 'horizontal' })
    expect(mm(roll, 'height')).toEqual([68, 71, 71])
    expect(mm(roll, 'width')).toEqual([297, 297, 297])
    expect(roll.lines.map((l) => l.orient)).toEqual(['h', 'h'])
    expect(mm(lay({ type: 'roll', direction: 'horizontal', side: 'inside' }), 'y')).toEqual([
      0, 71, 142,
    ])
  })

  it('a safe box is 5 mm inside its panel, never more than a quarter of it', () => {
    const [flap] = lay({ type: 'roll' }).panels
    expect(flap!.safe.x / MM).toBeCloseTo(5)
    expect(flap!.safe.width / MM).toBeCloseTo(87)
    const narrow = layoutFold({ type: 'accordion' }, 40 * MM, 200 * MM, MM).panels[0]!
    expect(narrow.safe.width / MM).toBeCloseTo(5)
  })

  it('widths are proportions and survive a resize', () => {
    const doc = createDocument({ name: 'Leaflet', width: 1123, height: 794 })
    doc.kind = 'design'
    doc.pages[0]!.fold = { type: 'roll', panels: [97, 100, 100] }
    resizeDocument(doc, 594, 420, true)
    const widths = foldLayout(doc, doc.pages[0])!.panels.map((p) => Math.round(p.width))
    expect(widths).toEqual([194, 200, 200])
  })

  it('a right-to-left leaflet opens the other way', () => {
    const out = lay({ type: 'roll' }, true)
    expect(names(out)).toEqual(['flap', 'back', 'cover'])
    expect(mm(out, 'x')).toEqual([200, 100, 0])
    expect(out.lines.map((l) => Math.round(l.pos / MM))).toEqual([200, 100])
  })

  it('folds every page outside and inside in turn, and a page added takes the other side', () => {
    const doc = createDocument({ name: 'Leaflet', width: 1123, height: 794 })
    doc.pages.push({ ...doc.pages[0]!, id: 'two' })
    foldDocument(doc, { type: 'half', side: 'inside' })
    expect(doc.pages.map((p) => p.fold)).toEqual([
      { type: 'half' },
      { type: 'half', side: 'inside' },
    ])
    const page = { ...doc.pages[0]!, id: 'three' }
    foldAfter(page, doc.pages[1])
    expect(page.fold).toEqual({ type: 'half' })
    foldDocument(doc, null)
    expect(doc.pages.some((p) => 'fold' in p)).toBe(false)
  })

  it('says what is wrong with a fold', () => {
    expect(foldProblem({ type: 'accordion', panels: [1, 1, 1] })).toBeNull()
    for (const bad of [
      null,
      { type: 'letter' },
      { type: 'half', direction: 'vertical' },
      { type: 'half', side: 'outside' },
      { type: 'roll', panels: [1, 1] },
      { type: 'z', panels: [1, 0, 1] },
    ])
      expect(foldProblem(bad)).not.toBeNull()
  })
})
