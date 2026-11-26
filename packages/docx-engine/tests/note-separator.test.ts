// SPDX-License-Identifier: Apache-2.0
/** The footnote separator paragraph (docs/spec/docs-word-fidelity.md, section 5). */
import { expect, it } from 'vitest'
import { noteSeparatorPara } from '../src/notes'

const part = (separator: string) =>
  '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:footnote w:type="separator" w:id="-1">${separator}</w:footnote>` +
  '<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr></w:p></w:footnote>' +
  '</w:footnotes>'

it('the separator paragraph keeps its style and direct spacing', () => {
  const xml = part(
    '<w:p><w:pPr><w:pStyle w:val="Sep"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
      '<w:r><w:separator/></w:r></w:p>',
  )
  expect(noteSeparatorPara(xml)).toEqual({
    styleId: 'Sep',
    spacing: { afterTwips: 0, lineRawTwips: 240, lineRule: 'auto' },
  })
})

it('a separator paragraph without properties takes Normal', () => {
  expect(noteSeparatorPara(part('<w:p><w:r><w:separator/></w:r></w:p>'))).toEqual({})
  expect(noteSeparatorPara('<w:footnotes/>')).toBeUndefined()
})
