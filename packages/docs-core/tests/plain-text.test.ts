// SPDX-License-Identifier: Apache-2.0
// Save As › Plain text (docs/spec/conversions.md, CLI matrix): what it keeps and when it
// warns that formatting was dropped.
import { describe, expect, it } from 'vitest'
import { documentPlainText } from '../src/plain-text'

const para = (text: string, attrs: Record<string, unknown> = {}) => ({
  type: 'docParagraph',
  attrs: { docxIndex: 3, styleId: null, align: null, aiChanged: false, ...attrs },
  content: [{ type: 'text', text }],
})

describe('plain text', () => {
  it('plain text of plain paragraphs gives no formatting warning', () => {
    const doc = { type: 'doc', content: [para('One'), para('Two', { styleId: 'Normal' })] }
    expect(documentPlainText(doc)).toEqual({ text: 'One\nTwo\n', formatted: false })
  })

  it('plain text warns when only paragraph alignment or a heading style is lost', () => {
    for (const attrs of [
      { align: 'center' },
      { styleId: 'Heading1' },
      { indentLeft: 20 },
      { lineRule: 'exact', lineRawTwips: 480 },
    ])
      expect(documentPlainText({ type: 'doc', content: [para('One', attrs)] }).formatted).toBe(true)
  })
})
