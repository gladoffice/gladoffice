// SPDX-License-Identifier: Apache-2.0
// The critic's `tic` check (docs/spec/agent-editors.md, Design critic).
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { critiqueDesign, estimateLayouter } from './critic'

const text = (partial: Parameters<typeof createText>[0]) =>
  createText({ fontSize: 40, color: '#111111', x: 100, width: 1200, ...partial })

function tics(...pages: CanvasElement[][]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  const [first] = doc.pages
  doc.pages = pages.map((elements, i) => ({ ...first!, id: `p${i}`, elements }))
  return critiqueDesign(doc, { layouter: estimateLayouter }).filter((i) => i.check === 'tic')
}

const title = (id: string, more: Parameters<typeof createText>[0] = {}) =>
  text({ id, role: 'title', text: 'Returns fell by a third', fontSize: 80, y: 200, ...more })

describe('tic', () => {
  it('tic flags labels over most headings and passes a single one', () => {
    const label = (id: string) =>
      text({ id, text: 'OUR APPROACH', fontSize: 24, y: 160, height: 32 })
    const role = text({ id: 'k3', role: 'eyebrow', text: 'Approach', fontSize: 24, y: 160 })
    const found = tics([label('k1'), title('a')], [label('k2'), title('b')], [role, title('c')])
    expect(found.map((i) => [i.page, i.ids, i.severity])).toEqual([
      [0, ['k1'], 'warn'],
      [1, ['k2'], 'warn'],
      [2, ['k3'], 'warn'],
    ])
    expect(found[0]!.message).toContain('3 of 3')
    expect(tics([label('k1'), title('a')], [title('b')], [title('c')])).toEqual([])
    // capitals far from the heading, or under it, are no label over it
    const far = (id: string) => text({ id, text: 'MONDAY', fontSize: 24, y: 700, height: 32 })
    expect(tics([far('1'), title('a')], [far('2'), title('b')], [far('3'), title('c')])).toEqual([])
  })

  it('tic flags a recoloured word of a heading and passes a link and a heading in one colour', () => {
    const runs = (word: object) => ({
      paragraphs: [{ runs: [{ text: 'Returns fell by a ' }, { text: 'third', ...word }] }],
    })
    const found = tics([title('t', runs({ color: '#ff0000' }))])
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain('"third"')
    expect(tics([title('t', runs({ fontWeight: 800 }))])).toEqual([])
    expect(tics([title('t', runs({ color: '#ff0000', href: 'https://example.com' }))])).toEqual([])
    expect(tics([title('t', { role: 'body', ...runs({ color: '#ff0000' }) })])).toEqual([])
  })

  it("tic flags a chain of middle dots and a button's arrow, and passes one dot and an arrow in a sentence", () => {
    const found = tics([
      text({ id: 'dots', text: 'Lisbon · 12 May · Free', y: 400 }),
      text({ id: 'cta', role: 'cta', text: 'Book a table →', y: 600 }),
    ])
    expect(found.map((i) => i.ids)).toEqual([['dots'], ['cta']])
    expect(
      tics([
        text({ id: 'dot', text: 'Lisbon · 12 May', y: 400 }),
        text({ id: 'foot', role: 'footer', text: 'Mola · Lisbon · 2026', y: 900 }),
        text({ id: 'way', text: 'Lisbon → Porto', y: 500 }),
        text({ id: 'ok', role: 'cta', text: 'Book a table', y: 600 }),
      ]),
    ).toEqual([])
  })
})
