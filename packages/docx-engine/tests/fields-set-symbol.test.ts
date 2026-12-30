// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx, type Block } from '../src/index'
import { buildDocx } from './helpers/build-docx'

function field(instr: string, result: string | null, rPr = ''): string {
  return (
    `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${rPr}<w:instrText xml:space="preserve">${instr}</w:instrText></w:r>` +
    (result === null ? '' : `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>${result}`) +
    `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`
  )
}

async function firstBlock(bodyXml: string) {
  const doc = await parseDocx(await buildDocx({ bodyXml }))
  return doc.blocks[0]
}

/** the paragraph's visible text (a field without a result holds a zero-width space) */
const shown = (block: Block) => block.runs?.map((r) => r.text.replace(/\u200b/g, '')).join('')

describe('docs-word-fidelity: SET and SYMBOL fields', () => {
  it('SET field shows no result', async () => {
    // corpus 105975: Word and LibreOffice draw nothing for SET; its cached "99" is not shown
    const alone = await firstBlock(
      `<w:p>${field(' SET TEST_VAR 99 ', '<w:bookmarkStart w:id="0" w:name="TEST_VAR"/><w:r><w:t>99</w:t></w:r><w:bookmarkEnd w:id="0"/>')}</w:p>`,
    )
    // an editable paragraph: the field is a run without visible text that keeps what it sets
    expect(shown(alone)).toBe('')
    expect(alone.runs?.[0]).toMatchObject({ instrField: 'SET TEST_VAR 99', fldBookmarkText: '99' })

    const withText = await firstBlock(
      `<w:p><w:r><w:t xml:space="preserve">Value </w:t></w:r>${field(' SET X 42 ', '<w:r><w:t>42</w:t></w:r>')}<w:r><w:t>set.</w:t></w:r></w:p>`,
    )
    expect(shown(withText)).toBe('Value set.')

    const simple = await firstBlock(
      '<w:p><w:r><w:t>Before</w:t></w:r><w:fldSimple w:instr=" SET Y 7 "><w:r><w:t>7</w:t></w:r></w:fldSimple></w:p>',
    )
    expect(simple.fieldDisplay?.left).toBe('Before')
  })

  it('SYMBOL field renders its character in its font', async () => {
    // corpus tdf85161: `\SYMBOL 94 \f "Symbol"` with no cached result is the
    // Symbol font's perpendicular sign, not a "Field (SYMBOL)" chip
    const sz24 = '<w:rPr><w:sz w:val="24"/></w:rPr>'
    const sym = await firstBlock(`<w:p>${field('\\SYMBOL 94 \\f "Symbol"', null, sz24)}</w:p>`)
    expect(sym.fieldDisplay).toMatchObject({ kind: 'text', left: '⊥', szHalfPoints: 24 })

    // a text font keeps the code point and draws it in that font, \s sets the size
    const text = await firstBlock(
      `<w:p><w:r><w:t xml:space="preserve">x </w:t></w:r>${field(' SYMBOL 0x41 \\f "Arial" \\s 14 ', null)}</w:p>`,
    )
    expect(text.fieldDisplay?.left).toBe('x A')
    const a = text.fieldDisplay?.runs?.find((r) => r.text === 'A')
    expect(a).toMatchObject({ font: 'Arial', sizeHalfPoints: 28 })

    // a cached result is replaced by the computed character
    const cached = await firstBlock(
      `<w:p>${field(' SYMBOL 183 \\f "Symbol" ', '<w:r><w:t>?</w:t></w:r>')}</w:p>`,
    )
    expect(cached.fieldDisplay?.left).toBe('•')
  })
})
