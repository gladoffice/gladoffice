// SPDX-License-Identifier: Apache-2.0
// A field written inside a single w:r (begin, instrText, separate and end as siblings,
// fixtures/docs/15-hyperlinks-bookmarks.docx) is one field, and the text after it stays.
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

describe('field characters sharing one run', () => {
  it('reads a whole field from one run and keeps the text after it', async () => {
    const bytes = await buildDocx({
      bodyXml:
        '<w:p><w:r><w:t xml:space="preserve">on page </w:t></w:r>' +
        '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/>' +
        '<w:instrText xml:space="preserve">PAGEREF contacts</w:instrText>' +
        '<w:fldChar w:fldCharType="separate"/><w:fldChar w:fldCharType="end"/></w:r>' +
        '<w:r><w:t>.</w:t></w:r></w:p>',
    })
    const parsed = await parseDocx(bytes)
    const runs = (parsed.blocks[0] as { runs: Array<{ text: string; instrField?: string }> }).runs
    expect(runs.map((r) => r.text).join('')).toBe('on page  .')
    const field = runs.find((r) => r.instrField !== undefined)
    expect(field?.instrField).toBe('PAGEREF contacts')
  })
})
