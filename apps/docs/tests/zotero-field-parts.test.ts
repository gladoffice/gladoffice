// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import JSZip from 'jszip'
import { buildBlankDocx, parseDocx, saveDocx, type Block } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { checkFields, heldFields } from '@gladoffice/docs-core/editor/convert/field-check'

type Parsed = Awaited<ReturnType<typeof parseDocx>>

const BIBLIOGRAPHY = ['Alpha, A. (2024).', 'Beta, B. (2023).', 'Gamma, G. (2022).']

function openEditor(blocks: Block[]): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(blocks) as never,
  })
}

const zoteroMark = (editor: Editor, instr: string, fieldId: number, fieldPart: string) =>
  editor.schema.marks.instrField.create({ instr, fieldId, fieldPart })

/** a saved document whose three paragraphs are one Zotero bibliography field */
async function bibliographyDoc(): Promise<Parsed> {
  const blank = await parseDocx(await buildBlankDocx())
  const editor = openEditor(blank.blocks)
  try {
    const paragraph = editor.state.doc.child(0).type
    const parts = ['begin', 'inside', 'end']
    const nodes = BIBLIOGRAPHY.map((text, index) =>
      paragraph.create(
        null,
        editor.schema.text(text, [
          zoteroMark(editor, 'ADDIN ZOTERO_BIBL {} CSL_BIBLIOGRAPHY', 1, parts[index]),
        ]),
      ),
    )
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, nodes))
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, blank.blocks)
    return parseDocx(await saveDocx(blank, plan.saveBlocks))
  } finally {
    editor.destroy()
  }
}

async function saveAndReopen(editor: Editor, parsed: Parsed) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const bytes = await saveDocx(parsed, plan.saveBlocks)
  // saved as the app saves: the field check after the writer
  checkFields(parsed.internal.originalBytes, bytes, heldFields(editor.getJSON() as PmNode))
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  const blocks = (await parseDocx(bytes)).blocks.filter((block) => !block.hidden)
  return { xml, blocks }
}

const tokenCount = (xml: string, type: string) =>
  (xml.match(new RegExp(`w:fldCharType="${type}"`, 'g')) ?? []).length
const fieldRuns = (blocks: Block[]) =>
  blocks.flatMap((block) => block.runs ?? []).filter((run) => run.instrField !== undefined)
const partsOf = (blocks: Block[]) => fieldRuns(blocks).map((run) => run.zoteroFieldPart)
const idsOf = (blocks: Block[]) => new Set(fieldRuns(blocks).map((run) => run.zoteroFieldId))
const textsOf = (blocks: Block[]) => blocks.map((b) => (b.runs ?? []).map((r) => r.text).join(''))

function blockRange(editor: Editor, index: number): { from: number; to: number } {
  let from = 0
  for (let i = 0; i < index; i++) from += editor.state.doc.child(i).nodeSize
  return { from, to: from + editor.state.doc.child(index).nodeSize }
}

describe('Zotero field parts are recomputed before saving', () => {
  it('round-trips an untouched bibliography as one begin/inside/end field', async () => {
    const parsed = await bibliographyDoc()
    const blocks = parsed.blocks.filter((block) => !block.hidden)
    expect(partsOf(blocks)).toEqual(['begin', 'inside', 'end'])
    expect(idsOf(blocks).size).toBe(1)
  })

  it('deleting the paragraph with the field end keeps one balanced field', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const { from, to } = blockRange(editor, 2)
      editor.view.dispatch(editor.state.tr.delete(from, to))
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(textsOf(blocks)).toEqual(['Alpha, A. (2024).', 'Beta, B. (2023).'])
      expect(partsOf(blocks)).toEqual(['begin', 'end'])
      expect(idsOf(blocks).size).toBe(1)
    } finally {
      editor.destroy()
    }
  })

  it('deleting the paragraph with the field begin keeps one balanced field', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const { from, to } = blockRange(editor, 0)
      editor.view.dispatch(editor.state.tr.delete(from, to))
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(textsOf(blocks)).toEqual(['Beta, B. (2023).', 'Gamma, G. (2022).'])
      expect(partsOf(blocks)).toEqual(['begin', 'end'])
    } finally {
      editor.destroy()
    }
  })

  it('splitting the begin run with Enter does not duplicate the field begin', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 7)))
      editor.commands.splitBlock()
      expect(editor.state.doc.childCount).toBe(4)
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(textsOf(blocks)).toEqual([
        'Alpha,',
        ' A. (2024).',
        'Beta, B. (2023).',
        'Gamma, G. (2022).',
      ])
      expect(partsOf(blocks)).toEqual(['begin', 'inside', 'inside', 'end'])
      expect(idsOf(blocks).size).toBe(1)
    } finally {
      editor.destroy()
    }
  })

  it('a field reduced to one run is written as a single-paragraph field', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const { from } = blockRange(editor, 1)
      const { to } = blockRange(editor, 2)
      editor.view.dispatch(editor.state.tr.delete(from, to))
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(partsOf(blocks)).toEqual(['single'])
    } finally {
      editor.destroy()
    }
  })

  it('text typed at the start and end of its paragraphs leaves a bibliography one field', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      for (const index of [2, 1, 0]) {
        const { from, to } = blockRange(editor, index)
        const { tr } = editor.state
        editor.view.dispatch(tr.insertText('!', to - 1).insertText('Z', from + 1))
      }
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(textsOf(blocks)).toEqual(BIBLIOGRAPHY.map((text) => `Z${text}!`))
      // before the first piece and behind the last one, it stands outside
      expect(xml).toMatch(/>Z<\/w:t><\/w:r><w:r><w:fldChar w:fldCharType="begin"/)
      expect(xml).toMatch(/fldCharType="end"\/><\/w:r><w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:t[^>]*>!</)
    } finally {
      editor.destroy()
    }
  })

  it('a paragraph moved between the pieces of a bibliography stays outside', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const { to } = blockRange(editor, 0)
      const own = editor.state.doc.child(0).type.create(null, editor.schema.text('Mine'))
      editor.view.dispatch(editor.state.tr.insert(to, own))
      const { xml } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([2, 2])
      expect(xml).toMatch(/fldCharType="end"\/><\/w:r><\/w:p><w:p>(?:(?!fldChar).)*Mine/)
    } finally {
      editor.destroy()
    }
  })

  it('a citation inserted between bibliography paragraphs splits it into two fields', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const { to } = blockRange(editor, 0)
      editor.view.dispatch(
        editor.state.tr.setSelection(TextSelection.create(editor.state.doc, to - 1)),
      )
      editor.commands.splitBlock()
      const citation = zoteroMark(editor, 'ADDIN ZOTERO_TEMP', 2, 'single')
      editor.view.dispatch(
        editor.state.tr.replaceSelectionWith(editor.schema.text('{Citation}', [citation]), false),
      )
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([3, 3])
      expect(textsOf(blocks)).toEqual([
        'Alpha, A. (2024).',
        '{Citation}',
        'Beta, B. (2023).',
        'Gamma, G. (2022).',
      ])
      expect(partsOf(blocks)).toEqual(['single', 'single', 'begin', 'end'])
      expect(idsOf(blocks).size).toBe(3)
    } finally {
      editor.destroy()
    }
  })

  it('runs that lost their ids on a clipboard round trip save as one field again', async () => {
    const parsed = await bibliographyDoc()
    const editor = openEditor(parsed.blocks)
    try {
      const type = editor.state.schema.marks.instrField
      let transaction = editor.state.tr
      editor.state.doc.descendants((node, pos) => {
        const mark = node.marks.find((candidate) => candidate.type === type)
        if (!node.isText || !mark) return
        transaction = transaction
          .removeMark(pos, pos + node.nodeSize, type)
          .addMark(
            pos,
            pos + node.nodeSize,
            type.create({ ...mark.attrs, fieldId: null, fieldPart: null }),
          )
      })
      editor.view.dispatch(transaction)
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([1, 1])
      expect(partsOf(blocks)).toEqual(['begin', 'inside', 'end'])
      expect(idsOf(blocks).size).toBe(1)
    } finally {
      editor.destroy()
    }
  })

  it('two pasted citations side by side with one instruction and different codes save as two fields', async () => {
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = openEditor(parsed.blocks)
    try {
      // EndNote's citations share `ADDIN EN.CITE`; each one's record is in its code
      const cite = (record: string) => ({
        type: 'instrField',
        attrs: {
          instr: 'ADDIN EN.CITE',
          code:
            '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
            `<w:r><w:instrText xml:space="preserve"> ADDIN EN.CITE </w:instrText></w:r>` +
            `<w:r><w:instrText>${record}</w:instrText></w:r>` +
            '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
        },
      })
      editor.commands.insertContent([
        { type: 'text', text: '(Doe)', marks: [cite('A')] },
        { type: 'text', text: '(Roe)', marks: [cite('B')] },
      ])
      const { xml } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([2, 2])
      expect(xml).toContain('<w:instrText>A</w:instrText>')
      expect(xml).toContain('<w:instrText>B</w:instrText>')
    } finally {
      editor.destroy()
    }
  })

  it('two pasted copies of a citation with text between them save as two fields', async () => {
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = openEditor(parsed.blocks)
    try {
      const lost = { type: 'instrField', attrs: { instr: 'ADDIN ZOTERO_ITEM CSL_CITATION {}' } }
      editor.commands.insertContent([
        { type: 'text', text: '(Doe)', marks: [lost] },
        { type: 'text', text: ' and again ' },
        { type: 'text', text: '(Doe)', marks: [lost] },
      ])
      const { xml, blocks } = await saveAndReopen(editor, parsed)
      expect([tokenCount(xml, 'begin'), tokenCount(xml, 'end')]).toEqual([2, 2])
      expect(textsOf(blocks)).toEqual(['(Doe) and again (Doe)'])
      expect(partsOf(blocks)).toEqual(['single', 'single'])
      expect(idsOf(blocks).size).toBe(2)
    } finally {
      editor.destroy()
    }
  })
})
