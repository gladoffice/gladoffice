// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const SECT = '<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>'

describe('section-break paragraphs (docs-word-fidelity 4)', () => {
  it('a section-break paragraph holding a page break keeps the break', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml:
          '<w:p><w:r><w:t>Section 6</w:t></w:r></w:p>' +
          `<w:p><w:pPr>${SECT}</w:pPr><w:r><w:br w:type="page"/></w:r></w:p>` +
          '<w:p><w:r><w:t>Summary</w:t></w:r></w:p>' +
          `<w:p><w:pPr>${SECT}</w:pPr></w:p>`,
      }),
    )
    const marks = parsed.blocks.filter((b) => b.label === 'Section break paragraph')
    expect(marks).toHaveLength(2)
    expect(marks[0].fieldDisplay).toEqual({ kind: 'pageBreak' })
    expect(marks[1].fieldDisplay).toBeUndefined()
  })
})
