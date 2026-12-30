// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '../utils/factory'
import type { ArtboardDocument } from '../types'
import { applyDesignOps, describeDesign } from './design-ops'

const apply = (doc: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(doc, ops)
  if ('failure' in out) throw new Error(JSON.stringify(out.failure))
  return out
}

const leaflet = () => {
  const doc = createDocument({ name: 'Leaflet', width: 1123, height: 794 })
  doc.kind = 'design'
  doc.pages.push(createPage())
  return doc
}

describe('setFold (docs/spec/leaflets.md, Agents)', () => {
  it('setFold folds every page, outside and inside in turn', () => {
    const { doc, records } = apply(leaflet(), [
      { op: 'setFold', type: 'roll', panels: [97, 100, 100] },
    ])
    expect(doc.pages.map((p) => p.fold)).toEqual([
      { type: 'roll', panels: [97, 100, 100] },
      { type: 'roll', panels: [97, 100, 100], side: 'inside' },
    ])
    const [outside] = (records[0] as unknown as { pages: { panels: { name: string }[] }[] }).pages
    expect(outside!.panels.map((p) => p.name)).toEqual(['flap', 'back', 'cover'])
    const none = apply(doc, [{ op: 'setFold', type: null }]).doc
    expect(none.pages.some((p) => 'fold' in p)).toBe(false)
  })

  it('folds one page on the side asked, and a page added after it takes the other', () => {
    const { doc } = apply(leaflet(), [
      { op: 'setFold', type: 'half', direction: 'horizontal', page: 1, side: 'inside' },
      { op: 'addPage' },
    ])
    expect(doc.pages.map((p) => p.fold)).toEqual([
      undefined,
      { type: 'half', direction: 'horizontal', side: 'inside' },
      { type: 'half', direction: 'horizontal' },
    ])
  })

  it('a read lists the panels', () => {
    const { doc } = apply(leaflet(), [{ op: 'setFold', type: 'cross' }])
    const [page] = describeDesign(doc).pages
    expect(page!.fold).toEqual({ type: 'cross' })
    expect(page!.panels).toHaveLength(4)
    expect(page!.panels![0]).toEqual({
      name: 'opening 2',
      x: 0,
      y: 0,
      width: 562,
      height: 397,
      safe: { x: 19, y: 19, width: 524, height: 359 },
      turned: true,
    })
    expect(describeDesign(leaflet()).pages[0]).not.toHaveProperty('panels')
  })

  it('refuses other kinds, a wrong number of panels and a side without a page', () => {
    const deck = leaflet()
    deck.kind = 'deck'
    expect(() => apply(deck, [{ op: 'setFold', type: 'half' }])).toThrow(/only a design/)
    const refuse = (op: Record<string, unknown>, why: RegExp) =>
      expect(() => apply(leaflet(), [{ op: 'setFold', ...op }])).toThrow(why)
    refuse({ type: 'roll', panels: [1, 1] }, /takes 3 panel widths/)
    refuse({ type: 'half', side: 'inside' }, /side needs a page/)
  })
})
