// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-layout-fields.md: a header STYLEREF stays a field so the renderer can
// evaluate it per page and an edited header saves it as a field again.
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const header = (body: string) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">Report — </w:t></w:r>${body}</w:p></w:hdr>`

const COMPLEX =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> STYLEREF &quot;Heading 1&quot; </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:rPr><w:b/></w:rPr><w:t>Contents</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

const SIMPLE =
  '<w:fldSimple w:instr=" STYLEREF &quot;Heading 1&quot; "><w:r><w:t>Contents</w:t></w:r></w:fldSimple>'

async function parseWithHeader(body: string) {
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rId61" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
    extraParts: [
      {
        path: 'word/header1.xml',
        xml: header(body),
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
      },
    ],
    sectPrExtra: '<w:headerReference w:type="default" r:id="rId61"/>',
  })
  return parseDocx(bytes)
}

describe('STYLEREF in a header', () => {
  it('keeps a STYLEREF field in a header as an instrField run', async () => {
    for (const body of [COMPLEX, SIMPLE]) {
      const parsed = await parseWithHeader(body)
      expect(parsed.headerText).toBe('Report — Contents')
      const runs = parsed.headerParas![0].runs
      const field = runs.find((r) => r.instrField !== undefined)
      expect(field?.text).toBe('Contents')
      expect(field?.instrField).toBe('STYLEREF "Heading 1"')
    }
  })

  it('keeps the cached result formatting', async () => {
    const parsed = await parseWithHeader(COMPLEX)
    const field = parsed.headerParas![0].runs.find((r) => r.instrField !== undefined)
    expect(field?.bold).toBe(true)
  })
})
