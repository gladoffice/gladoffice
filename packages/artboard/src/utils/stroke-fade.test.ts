// SPDX-License-Identifier: Apache-2.0
// A stroke fading out over the last part of its length (docs/spec/editors/design-formatting.md,
// Stroke fade): which shapes fade, the slices, and the SVG export's mask.
import { describe, expect, it } from 'vitest'
import { createDocument, createShape } from './factory'
import { strokeFadeOf } from './stroke-fade'
import { fadeCuts } from './fade-cuts'
import { pageToSvg } from '../export/svg'

const arc = (over = {}) =>
  createShape({
    id: 'bow',
    shapeId: 'prst:arc',
    adjust: { adj1: 10800000, adj2: 0 },
    width: 400,
    height: 400,
    strokeWidth: 20,
    strokeFade: 0.3,
    ...over,
  })

describe('stroke fade', () => {
  it('which strokes fade: one plain piece with a width, a share in 0–1', () => {
    expect(strokeFadeOf(arc())).toBe(0.3)
    expect(strokeFadeOf(arc({ strokeFade: 'x' }))).toBe(0)
    expect(strokeFadeOf(arc({ strokeFade: -1 }))).toBe(0)
    expect(strokeFadeOf(arc({ strokeFade: 4 }))).toBe(1)
    expect(strokeFadeOf(arc({ strokeWidth: 0 }))).toBe(0)
    expect(strokeFadeOf(arc({ strokeCompound: 'dbl' }))).toBe(0)
    // a bracket pair's line is two pieces
    expect(strokeFadeOf(arc({ shapeId: 'prst:bracketPair', adjust: undefined }))).toBe(0)
  })

  it('the slices stack over the faded stretch, hidden more and more', () => {
    const cuts = fadeCuts(400, 0.3)
    expect(cuts).toHaveLength(24)
    expect(cuts[0]).toMatchObject({ start: 280, end: 400, last: false })
    expect(cuts.at(-1)).toMatchObject({ end: 400, cut: 1, last: true })
    // stacked: past the k-th start, k/24 is hidden
    let left = 1
    cuts.forEach((c, k) => {
      left *= 1 - c.cut
      expect(left).toBeCloseTo(1 - (k + 1) / 24, 3)
      expect(c.start).toBeCloseTo(280 + 5 * k, 6)
    })
  })

  it('the SVG export masks a faded stroke', () => {
    const doc = createDocument({ width: 600, height: 600 })
    doc.pages[0]!.elements.push(arc())
    const svg = pageToSvg(doc, 0)
    const mask = /<mask id="([^"]+)"[^>]*>(.*?)<\/mask>/s.exec(svg)!
    expect(mask[2]).toContain('fill="#fff"')
    expect(mask[2]!.match(/stroke-opacity/g)).toHaveLength(24)
    // the stroke masked, apart from the fill
    expect(svg).toContain(`mask="url(#${mask[1]})"`)
  })
})
