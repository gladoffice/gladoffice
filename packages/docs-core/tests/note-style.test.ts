// SPDX-License-Identifier: Apache-2.0
/** Note paragraph style resolution (docs/spec/docs-word-fidelity.md, section 5). */
import { expect, it } from 'vitest'
import { noteLineHeightPx, noteSeparatorPx, resolveNoteStyle } from '../src/line-metrics/notes-hf'

const parsed = {
  styles: new Map([
    ['Normal', { display: {} }],
    [
      'FootnoteText',
      {
        display: {
          sizeHalfPoints: 20,
          lineRule: 'auto' as const,
          lineRawTwips: 240,
          spaceAfterTwips: 0,
          indentLeftTwips: 720,
          indentFirstLineTwips: -720,
        },
      },
    ],
  ]),
  docDefaults: { sizeHalfPoints: 22, asciiFont: 'Liberation Sans', spaceAfterTwips: 160 },
}

it("the note style's hanging indent is resolved", () => {
  expect(resolveNoteStyle(parsed, 'FootnoteText')).toMatchObject({
    sizeHalfPoints: 20,
    spaceAfterTwips: 0,
    indentLeftTwips: 720,
    indentFirstLineTwips: -720,
  })
})

it('a direct note indent wins over the style', () => {
  const style = resolveNoteStyle(parsed, 'FootnoteText', undefined, { firstLineTwips: -180 })
  expect(style).toMatchObject({ indentLeftTwips: 720, indentFirstLineTwips: -180 })
})

it('a note style without a font takes the document default font', () => {
  expect(resolveNoteStyle(parsed, 'FootnoteText').fontFamily).toBe('Liberation Sans')
  expect(resolveNoteStyle(parsed).fontFamily).toBe('Liberation Sans')
})

it('the separator line is sized by its paragraph: Normal with its spacing, or its direct spacing', () => {
  // no properties of its own: Normal (docDefaults here), its 8pt space after included
  const normal = noteLineHeightPx(undefined, resolveNoteStyle(parsed)) + 160 / 15
  const sep = { pictureHeights: [0], rest: [] }
  expect(noteSeparatorPx({ ...parsed, footnoteSeparator: sep }, undefined)).toBeCloseTo(normal)
  // Word's own separator: single line, no space after
  const single = { afterTwips: 0, lineRawTwips: 240, lineRule: 'auto' as const }
  expect(
    noteSeparatorPx({ ...parsed, footnoteSeparator: { ...sep, spacing: single } }, undefined),
  ).toBeCloseTo(noteLineHeightPx(undefined, resolveNoteStyle(parsed, undefined, single)))
  expect(noteSeparatorPx(parsed, undefined)).toBeUndefined()
})
