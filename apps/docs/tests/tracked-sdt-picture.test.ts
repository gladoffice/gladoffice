// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const BY = 'w:author="Alice" w:date="2024-01-01T00:00:00Z"'
const PICTURE_RUN =
  '<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
/** a two-paragraph content control; the first paragraph is a tracked insertion holding a picture */
const BODY =
  '<w:sdt><w:sdtPr><w:alias w:val="Box"/></w:sdtPr><w:sdtContent>' +
  `<w:p><w:pPr><w:rPr><w:ins w:id="7" ${BY}/></w:rPr></w:pPr><w:ins w:id="8" ${BY}>${PICTURE_RUN}</w:ins></w:p>` +
  '<w:p><w:r><w:t>Second</w:t></w:r></w:p>' +
  '</w:sdtContent></w:sdt>'

/** fails on a close tag that does not match its open, or an element left open */
function assertBalanced(xml: string): void {
  const stack: string[] = []
  for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g)) {
    if (m[3] === '/') continue
    if (m[1] === '/') {
      const open = stack.pop()
      if (open !== m[2]) throw new Error(`</${m[2]}> closes <${open}>`)
    } else stack.push(m[2]!)
  }
  expect(stack).toEqual([])
}

describe('a tracked picture paragraph inside a content control', () => {
  it('resizing a tracked picture inside a content control saves well-formed XML', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, withImage: true }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    let at = -1
    editor.state.doc.forEach((node, offset) => {
      if (at < 0 && node.type.name === 'docProtected') at = offset
    })
    expect(at).toBeGreaterThanOrEqual(0)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        imageWidthPx: 50,
        imageHeightPx: 50,
      }),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBeGreaterThan(0)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>') + 9)
    assertBalanced(body)
    expect(body).toContain('cx="476250"')
    // the revision stays on the paragraph inside the control, Word's way
    expect(body).not.toMatch(/<w:ins\b[^>]*>\s*<w:sdt\b/)
    expect(body).toMatch(/<w:sdtContent><w:p\b/)
    const reparsed = await parseDocx(saved)
    expect(reparsed.blocks[0]!.blockRevision).toMatchObject({ kind: 'ins', author: 'Alice' })
    editor.destroy()
  })
})
