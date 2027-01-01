// SPDX-License-Identifier: Apache-2.0
// Paragraph controls (docs/spec/editors.md, Paragraph controls).
import { describe, expect, it } from 'vitest'
import type { ParagraphProps, TextAlign } from '../types'
import { createText } from '../utils/factory'
import { directed, formatParagraphs, laidParagraphs, paragraphsIn, textParagraphs } from './runs'

describe('paragraph commands touch the selected paragraphs only', () => {
  const box = () => createText({ text: 'One\nTwo\nThree', align: 'left' })

  it('finds the paragraphs of a range or a caret', () => {
    const el = box()
    expect(paragraphsIn(el, 0, 0)).toEqual([0])
    expect(paragraphsIn(el, 5, 5)).toEqual([1])
    expect(paragraphsIn(el, 2, 6)).toEqual([0, 1])
    // a selection that ends where a paragraph starts leaves that paragraph alone
    expect(paragraphsIn(el, 0, 4)).toEqual([0])
    expect(paragraphsIn(el, 0, 13)).toEqual([0, 1, 2])
  })

  it('aligns, spaces and indents those paragraphs, and clears what equals the box', () => {
    const el = box()
    formatParagraphs(el, { start: 5, end: 5 }, (p) => ({ ...p, align: 'center', spaceAfter: 12 }))
    formatParagraphs(el, { start: 4, end: 9 }, (p) => ({ ...p, level: (p.level ?? 0) + 1 }))
    const props = textParagraphs(el).map(({ runs: _r, ...p }) => p)
    expect(props).toEqual([{}, { align: 'center', spaceAfter: 12, level: 1 }, { level: 1 }])
    expect(el.text).toBe('One\nTwo\nThree')
    // everything back to the box's own alignment and level 0: no paragraph data left
    formatParagraphs(el, null, () => ({ align: 'left' }))
    expect(el.paragraphs).toBeUndefined()
  })
})

describe('the space at the ends of a box does not count, as in PowerPoint', () => {
  const spaced = (text: string) => ({ runs: [{ text }], spaceBefore: 10, spaceAfter: 20 })
  const el = () => ({
    ...createText({ text: '' }),
    paragraphs: [spaced('One'), spaced('Two'), spaced('Three')],
  })

  it('the first paragraph has no space before it, the last none after it', () => {
    expect(laidParagraphs(el()).map((p) => [p.spaceBefore, p.spaceAfter])).toEqual([
      [undefined, 20],
      [10, 20],
      [10, undefined],
    ])
  })
})

describe("a paragraph's direction keeps in the model and the editor", () => {
  it('sets right to left on the chosen paragraphs and draws it as CSS direction', async () => {
    const { paragraphCss, paragraphData } = await import('./dom')
    const el = createText({ text: 'One\nשלום' })
    formatParagraphs(el, { start: 5, end: 5 }, (p) => ({ ...p, rtl: true }))
    const [one, two] = textParagraphs(el)
    expect(one!.rtl).toBeUndefined()
    expect(two!.rtl).toBe(true)
    expect(paragraphCss(two!)).toContain('direction:rtl')
    expect(JSON.parse(paragraphData(two!)!)).toEqual({ rtl: true })
    formatParagraphs(el, null, (p) => ({ ...p, rtl: undefined }))
    expect(el.paragraphs).toBeUndefined()
  })

  it('a paragraph that turns keeps to the edge it starts at; centred and justified text stays', () => {
    const turn = (align: TextAlign, rtl: boolean, p: ParagraphProps = {}) =>
      directed(p, rtl, { align })
    expect(turn('left', true)).toEqual({ rtl: true, align: 'right' })
    expect(turn('right', true).align).toBeUndefined()
    expect(turn('center', true).align).toBeUndefined()
    expect(turn('left', true, { align: 'justify' }).align).toBe('justify')
    expect(turn('right', true, { align: 'left' }).align).toBe('right')
    // and back; one already in that direction stays as it is, as an opened one may
    expect(turn('right', false, { rtl: true })).toEqual({ align: 'left' })
    expect(turn('left', true, { rtl: true })).toEqual({ rtl: true })
    expect(turn('right', false)).toEqual({})
  })
})
