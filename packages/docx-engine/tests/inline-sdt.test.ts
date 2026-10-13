// SPDX-License-Identifier: Apache-2.0
// Inline content controls around edited runs (docs/spec/docs-source-roundtrip.md).
import { describe, expect, it } from 'vitest'
import type { InlineSdt } from '../src/index'
import { inlineRunsXml } from '../src/generate'

describe('inline content controls', () => {
  it('a content control split by a tracked change writes its id once', () => {
    const sdt: InlineSdt = {
      key: 0,
      pr: '<w:sdtPr><w:id w:val="7"/><w:showingPlcHdr/></w:sdtPr>',
      text: 'Name',
    }
    const xml = inlineRunsXml([
      { text: 'Na', sdt },
      { text: 'X', sdt, ins: { author: 'A', id: '1' } },
      { text: 'me', sdt },
    ])
    expect(xml.match(/<w:sdt>/g)).toHaveLength(3)
    expect(xml.match(/<w:id w:val="7"\/>/g)).toHaveLength(1)
    // the user typed into it: no longer the placeholder
    expect(xml).not.toContain('showingPlcHdr')
    expect(xml).toMatch(/<w:ins [^>]*><w:sdt>/)
  })
})
