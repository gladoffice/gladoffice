// SPDX-License-Identifier: Apache-2.0
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown, markdownToDocx, markdownToHtml } from '../src/index'

const documentXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']!)

describe('markdown pipeline', () => {
  it('turns headings, lists, tables and formulas into a Word document', async () => {
    const bytes = await markdownToDocx(
      '# Report\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nEuler: $e^{i\\pi}+1=0$\n\n$$\nx^2+y^2\n$$\n',
    )
    expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
    const xml = documentXml(bytes)
    expect(xml).toContain('Report')
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('<w:numPr>')
    // display math becomes a Word equation; inline math keeps its LaTeX source
    expect(xml).toContain('<m:oMath')
    expect(xml).toContain('$e^{i\\pi}+1=0$')
  })

  it('keeps an image it can load and falls back to alt text otherwise', async () => {
    const png = { base64: 'iVBORw0KGgo=', mime: 'image/png', widthPx: 10, heightPx: 10 }
    const kept = documentXml(
      await markdownToDocx('![logo](local.png)', async (src) => (src === 'local.png' ? png : null)),
    )
    expect(kept).toContain('<w:drawing>')
    const fallback = documentXml(await markdownToDocx('![The logo](https://example.com/x.png)'))
    expect(fallback).toContain('The logo')
    expect(fallback).not.toContain('<w:drawing>')
  })

  it('converts between Markdown and HTML', async () => {
    expect(await markdownToHtml('# Hi', 'Notes')).toContain('<h1>Hi</h1>')
    expect((await htmlToMarkdown('<h2>Sub</h2><p><strong>bold</strong></p>')).trim()).toBe(
      '## Sub\n\n**bold**',
    )
  })
})
