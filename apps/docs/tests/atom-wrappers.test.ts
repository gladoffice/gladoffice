// SPDX-License-Identifier: Apache-2.0
/**
 * What stands around an atom of a paragraph (an equation, a note reference, an index entry,
 * a phonetic guide): a tracked change, a comment, a content control, a link
 * (docs/spec/docs-source-roundtrip.md, Writer hygiene).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx, saveDocx, type SaveOptions } from '@gladoffice/docx-engine'
import { commentAnchors as agentAnchors } from '@gladoffice/docs-core/ai/protocol'
import {
  addCommentToRange,
  addReplyToCommentRange,
  commentAnchors,
  commentIdsAt,
  removeCommentsFromDoc,
} from '@gladoffice/docs-core/editor/comments'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
} from '../../../packages/docx-engine/tests/helpers/build-docx'

const text = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`
const MATH = '<m:oMath><m:r><m:t>E=mc</m:t></m:r></m:oMath>'
const REV = 'w:id="5" w:author="B" w:date="2026-01-01T00:00:00Z"'
const ATOMS = {
  'an inline equation': MATH,
  'a display equation': `<m:oMathPara>${MATH}</m:oMathPara>`,
  'an index entry':
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> XE "Term" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>',
  'a phonetic guide':
    '<w:r><w:ruby><w:rubyPr/><w:rt><w:r><w:t>kan</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>漢</w:t></w:r></w:rubyBase></w:ruby></w:r>',
  'a note reference': '<w:r><w:footnoteReference w:id="2"/></w:r>',
  'a picture': IMAGE_PARAGRAPH_XML.replace(/^<w:p>|<\/w:p>$/g, ''),
  'a line break': '<w:r><w:br/></w:r>',
}
const WRAPPERS: Record<string, (x: string) => string> = {
  del: (x) => `<w:del ${REV}>${x}</w:del>`,
  ins: (x) => `<w:ins ${REV}>${x}</w:ins>`,
  moved: (x) =>
    `<w:moveToRangeStart w:id="8" w:author="B" w:name="move1"/><w:moveTo ${REV}>${x}</w:moveTo><w:moveToRangeEnd w:id="8"/>`,
  comment: (x) => `<w:commentRangeStart w:id="0"/>${x}<w:commentRangeEnd w:id="0"/>`,
  'content control': (x) =>
    `<w:sdt><w:sdtPr><w:id w:val="4"/></w:sdtPr><w:sdtContent>${x}</w:sdtContent></w:sdt>`,
  link: (x) => `<w:hyperlink w:anchor="x">${x}</w:hyperlink>`,
}

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

async function open(inner: string) {
  const parsed = await parseDocx(
    await buildDocx({
      withImage: true,
      bodyXml: `<w:p>${text('A ')}${inner}${text(' B')}</w:p><w:p>${text('second')}</w:p>`,
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  const save = async (options?: SaveOptions) => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const files = unzipSync(await saveDocx(parsed, plan.saveBlocks, options))
    const xml = strFromU8(files['word/document.xml']!)
    return /<w:p[ >][\s\S]*?<\/w:p>/.exec(xml)![0].replace(/^<w:p[^>]*>|<\/w:p>$/g, '')
  }
  return { editor, save }
}

describe.each(Object.entries(ATOMS))('around %s', (atomName, atom) => {
  it.each(Object.entries(WRAPPERS))('%s stays', async (name, wrap) => {
    const { editor, save } = await open(wrap(atom))
    const source = text('A ') + wrap(atom) + text(' B')
    // an edit elsewhere writes the paragraph as it was read
    editor.commands.deleteRange({
      from: editor.state.doc.child(0).nodeSize,
      to: editor.state.doc.content.size,
    })
    expect(await save()).toBe(source)
    // an edit of the paragraph's own text writes it again with the wrapper
    editor.commands.insertContentAt(1, 'New ')
    const xml = await save()
    expect(xml).toContain('New ')
    if (name === 'comment')
      expect(xml).toMatch(
        /A <\/w:t><\/w:r><w:commentRangeStart w:id="0"\/>[\s\S]+<w:commentRangeEnd w:id="0"\/>[\s\S]* B</,
      )
    else {
      const [open, close] = wrap('|').split('|')
      expect(xml).toContain(/<w:(?:del|ins|moveTo|sdtPr|hyperlink)\b[^>]*>/.exec(open!)![0])
      expect(xml).toMatch(new RegExp(`${/<\/w:\w+>/.exec(close!)![0]}[\\s\\S]* B<`))
    }
    if (atomName.includes('equation')) expect(xml).toContain(MATH)
  })

  it('a comment on it is found, answered, extended and deleted', async () => {
    const { editor, save } = await open(WRAPPERS.comment!(atom))
    expect(commentAnchors(editor.state.doc)).toEqual([{ id: '0', from: 3, to: 4 }])
    expect(commentIdsAt(editor.state, 3)).toEqual(['0'])
    expect(agentAnchors(editor).get('0')?.blockIndex).toBe(0)
    expect(addReplyToCommentRange(editor, '0', '1')).toBe(true)
    addCommentToRange(editor, 1, 6, '2')
    expect((await save()).match(/<w:commentRangeStart w:id="2"\/>/g)).toHaveLength(1)
    removeCommentsFromDoc(editor, ['0', '1', '2'])
    expect(commentAnchors(editor.state.doc)).toEqual([])
    expect(await save({ comments: [] })).not.toContain('w:comment')
  })

  it('Accept and Reject act on it', async () => {
    const holds = async (wrap: string, act: (editor: Editor) => void) => {
      const { editor, save } = await open(WRAPPERS[wrap]!(atom))
      act(editor)
      const xml = await save()
      expect(xml).not.toMatch(/<w:(?:ins|del|moveTo)\b/)
      return (
        xml !== text('A ') + text(' B') &&
        /m:oMath|XE|w:ruby|footnoteReference|w:drawing|w:br/.test(xml)
      )
    }
    expect(await holds('del', acceptAllRevisions)).toBe(false)
    expect(await holds('del', rejectAllRevisions)).toBe(true)
    expect(await holds('ins', acceptAllRevisions)).toBe(true)
    expect(await holds('ins', rejectAllRevisions)).toBe(false)
  })
})
