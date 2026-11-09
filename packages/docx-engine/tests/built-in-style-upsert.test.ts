// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

describe('built-in style definitions added on first use (docs/spec/docs-built-in-styles.md)', () => {
  it('applying a missing built-in style adds its definition first', async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: '<w:p><w:r><w:t>x</w:t></w:r></w:p>' }),
    )
    const blocks = parsed.blocks
      .filter((b) => !b.hidden && b.docxIndex !== null)
      .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! }))
    const saved = await saveDocx(parsed, blocks, {
      styleUpserts: [
        {
          styleId: 'HTMLPreformatted',
          type: 'paragraph',
          name: 'HTML Preformatted',
          builtIn: true,
          uiPriority: 99,
          pPr: { shadingFill: 'F2F3F5', spaceAfterTwips: 0 },
          rPr: { font: 'Consolas', sizeHalfPoints: 20 },
        },
        { styleId: 'Custom', type: 'paragraph', name: 'Custom' },
      ],
    })
    const xml = await (await JSZip.loadAsync(saved)).file('word/styles.xml')!.async('string')
    const code = /<w:style\b[^>]*w:styleId="HTMLPreformatted"[\s\S]*?<\/w:style>/.exec(xml)![0]
    // Word's own style: no w:customStyle, Word's order, shading before spacing (schema order)
    expect(code).not.toContain('w:customStyle')
    expect(code).toContain('<w:uiPriority w:val="99"/>')
    expect(code).toMatch(/<w:shd w:val="clear" w:color="auto" w:fill="F2F3F5"\/><w:spacing/)
    expect(xml).toMatch(
      /w:styleId="Custom" w:customStyle="1"|w:customStyle="1"[^>]*w:styleId="Custom"/,
    )
    const style = (await parseDocx(saved)).styles.get('HTMLPreformatted')!
    expect(style).toMatchObject({
      uiPriority: 99,
      display: { shadingFill: 'F2F3F5', font: 'Consolas' },
    })
    expect(style.custom).toBeFalsy()
  })
})
