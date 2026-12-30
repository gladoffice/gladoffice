// SPDX-License-Identifier: Apache-2.0
// The ops that fix a design critic's finding (docs/spec/agent-editors.md, Design critic, Fix ops).
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import { createDocument, createShape, createText } from '../utils/factory'
import { estimateLayouter, type CriticCheck } from './critic'
import { applyFix, critiqueWithFixes } from './design-fix'

function deck(elements: CanvasElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = elements
  return doc
}
const text = (partial: Parameters<typeof createText>[0]) =>
  createText({ fontSize: 40, color: '#111111', ...partial })
const check = (doc: ReturnType<typeof deck>) =>
  critiqueWithFixes(doc, { layouter: estimateLayouter })

/** the finding's fix run: the page has no such finding any more */
function fixed(elements: CanvasElement[], of: CriticCheck) {
  const doc = deck(elements)
  const issue = check(doc).find((i) => i.check === of)
  expect(issue, of).toBeDefined()
  expect(issue!.ops, `${of}: ${issue!.fix}`).toBeDefined()
  const next = applyFix(doc, issue!.ops!)!
  expect(check(next).filter((i) => i.check === of)).toEqual([])
  return next.pages[0]!.elements
}

describe('fix ops of the design critic', () => {
  it('a finding with a mechanical fix carries ops that remove it', () => {
    const long = 'A sentence that is far too long for this small fixed box'
    const [grown] = fixed(
      [text({ id: 'a', text: long, x: 100, y: 100, width: 300, height: 50, autoHeight: false })],
      'overflow',
    )
    expect(grown!.height).toBeGreaterThan(50)

    const [moved] = fixed(
      [text({ id: 'a', text: 'Results', x: 1850, y: 100, width: 300 })],
      'off-page',
    )
    expect(moved!.x).toBeLessThan(1850)

    const [dark] = fixed(
      [text({ id: 'a', text: 'Pale words', x: 100, y: 100, width: 600, color: '#dddddd' })],
      'contrast',
    )
    expect((dark as { color?: string }).color).not.toBe('#dddddd')

    const [large] = fixed(
      [text({ id: 'a', text: 'Small print', x: 100, y: 100, width: 600, fontSize: 12 })],
      'small-text',
    )
    expect((large as { fontSize?: number }).fontSize).toBe(24)

    const apart = fixed(
      [
        text({ id: 'a', text: 'First heading', x: 100, y: 100, width: 600 }),
        text({ id: 'b', text: 'Second line', x: 100, y: 110, width: 600 }),
      ],
      'overlap',
    )
    expect(Math.abs(apart[1]!.y - apart[0]!.y)).toBeGreaterThan(40)

    const order = fixed(
      [
        text({ id: 'a', text: 'Under a card', x: 100, y: 100, width: 600 }),
        createShape({ id: 'card', x: 80, y: 80, width: 700, height: 200, fill: '#eef2ff' }),
      ],
      'overlap',
    )
    expect(order.map((el) => el.id)).toEqual(['card', 'a'])

    const cards = [0, 1, 2].map((i) =>
      createShape({
        id: `c${i}`,
        x: i === 1 ? 103 : 100,
        y: 100 + i * 240,
        width: 500,
        height: 200,
      }),
    )
    expect(fixed(cards, 'misaligned').map((el) => el.x)).toEqual([100, 100, 100])
  })

  it('a fix that would bring another finding, or change a locked element, is not offered', () => {
    const long = text({
      id: 'a',
      text: 'A sentence that is far too long for this small fixed box',
      x: 100,
      y: 100,
      width: 300,
      height: 50,
      autoHeight: false,
    })
    expect(check(deck([{ ...long, locked: true }]))[0]).not.toHaveProperty('ops')
    // moved down it would leave the page, moved up it would run into the title above
    const crowd = [
      text({ id: 't', text: 'Title', x: 100, y: 900, width: 600 }),
      text({ id: 'a', text: 'First', x: 100, y: 955, width: 600 }),
      text({ id: 'b', text: 'Second', x: 100, y: 1010, width: 600 }),
      text({ id: 'c', text: 'Third', x: 100, y: 1020, width: 600 }),
    ]
    const issue = check(deck(crowd)).find((i) => i.check === 'overlap' && i.ids.includes('c'))
    expect(issue).toBeDefined()
    expect(issue).not.toHaveProperty('ops')
  })

  it('the tries stay out of the result', () => {
    for (const issue of check(deck([text({ id: 'a', text: 'Results', x: 1850, width: 300 })])))
      expect(issue).not.toHaveProperty('tries')
  })
})
