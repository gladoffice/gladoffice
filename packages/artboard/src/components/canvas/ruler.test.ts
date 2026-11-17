// SPDX-License-Identifier: Apache-2.0
// Rulers, gridlines and guides in real inches (docs/spec/editors/design.md, PDF and print
// page size): a design's px are CSS px, a deck's PowerPoint's.
import { describe, expect, it } from 'vitest'
import { createDocument } from '../../utils/factory'
import { pxPerInch } from '../../utils/pages'
import { guideInches, rulerTicks } from './ruler'

const a4 = { ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const }
const deck = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }

describe('rulers and guides', () => {
  it("a design's ruler is in real inches: A4 is 8.27 in wide", () => {
    const ticks = rulerTicks(a4.width, pxPerInch(a4))
    const labelled = ticks.filter((t) => t.label !== null)
    // zero at the centre, an inch every 96 px, 4 in to each side (8.27 in in all)
    expect(labelled.map((t) => t.label)).toEqual(['4', '3', '2', '1', '0', '1', '2', '3', '4'])
    expect(labelled[5]!.at - labelled[4]!.at).toBe(96)
    // the last eighth fits inside the page: 4.125 in from the centre
    expect(Math.max(...ticks.map((t) => t.at))).toBeCloseTo(397 + 4.125 * 96, 6)
  })

  it("a deck's ruler keeps PowerPoint's inches", () => {
    const labelled = rulerTicks(deck.width, pxPerInch(deck)).filter((t) => t.label !== null)
    expect(labelled.map((t) => t.label)).toEqual([
      '6',
      '5',
      '4',
      '3',
      '2',
      '1',
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ])
    expect(labelled[1]!.at - labelled[0]!.at).toBe(144)
  })

  it("a guide's readout is its distance from the centre in the document's inches", () => {
    // a guide at an A4 page's left margin of 1 in
    expect(guideInches(397 - 96, a4.width, pxPerInch(a4))).toBe('1.00')
    expect(guideInches(960 + 144, deck.width, pxPerInch(deck))).toBe('1.00')
  })
})
