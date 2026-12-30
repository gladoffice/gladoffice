// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { editAndSave, saved } from './helpers/checked-save'
import { executeTool } from '@gladoffice/docs-core/ai/tools'

// docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines

const ATTRS =
  '<w:pPr><w:spacing w:before="156" w:beforeLines="50" w:afterLines="100"/>' +
  '<w:ind w:leftChars="100" w:rightChars="100" w:hangingChars="200"/></w:pPr>'
const BODY =
  `<w:p>${ATTRS}<w:r><w:t>in characters</w:t></w:r></w:p>` +
  '<w:p><w:r><w:rPr><w:sz w:val="32"/></w:rPr><w:t>plain</w:t></w:r></w:p>'
const NUM_IDS = { bullet: null, ordered: null }

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

async function openEditor(bodyXml = BODY) {
  const { editorExtensions } = await import('@gladoffice/docs-core/editor/extensions')
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  return { editor, parsed }
}

async function ops(editor: Editor, list: Record<string, unknown>[]) {
  const exec = await executeTool(
    editor,
    { id: 't', name: 'apply_ops', input: { ops: list } },
    NUM_IDS,
  )
  expect(exec.isError, JSON.stringify(exec)).toBeFalsy()
}

async function saveAndReparse(editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  return parseDocx(await saveDocx(parsed, plan.saveBlocks))
}

describe('indents in characters and spacing in lines through the editor', () => {
  it('an unedited paragraph keeps every character and line attribute byte for byte', async () => {
    const { editor, parsed } = await openEditor()
    const reparsed = await saveAndReparse(editor, parsed)
    expect(reparsed.internal.documentXml).toContain(ATTRS)
  })

  it('an alignment edit keeps the characters and lines', async () => {
    const { editor, parsed } = await openEditor()
    await ops(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, align: 'center' },
    ])
    const xml = (await saveAndReparse(editor, parsed)).internal.documentXml
    for (const attr of [
      'w:beforeLines="50"',
      'w:afterLines="100"',
      'w:leftChars="100"',
      'w:rightChars="100"',
      'w:hangingChars="200"',
    ])
      expect(xml).toContain(attr)
  })

  it('setParagraphFormat in characters and lines saves w:firstLineChars and w:beforeLines', async () => {
    const { editor, parsed } = await openEditor()
    await ops(editor, [
      {
        op: 'setParagraphFormat',
        target: { blockIndexes: [1] },
        indentFirstLine: '2ch',
        spaceBefore: '1line',
      },
    ])
    // 16 pt first run: two characters are 640 twips; one line without a grid is 240
    expect(editor.state.doc.child(1).attrs).toMatchObject({
      indentFirstLine: 640,
      spaceBefore: 240,
    })
    const reparsed = await saveAndReparse(editor, parsed)
    const xml = reparsed.internal.documentXml
    expect(xml).toContain('w:firstLineChars="200"')
    expect(xml).toContain('w:beforeLines="100"')
    expect(reparsed.blocks[1].format).toMatchObject({ indentFirstLine: 640, spaceBefore: 240 })
  })

  it('an op on one side keeps the file other sides in characters and lines', async () => {
    const { editor, parsed } = await openEditor()
    await ops(editor, [
      {
        op: 'setParagraphFormat',
        target: { blockIndexes: [0] },
        indentRight: '3ch',
        spaceAfter: '2line',
      },
    ])
    const xml = (await saveAndReparse(editor, parsed)).internal.documentXml
    for (const attr of [
      'w:rightChars="300"',
      'w:leftChars="100"',
      'w:hangingChars="200"',
      'w:afterLines="200"',
      'w:beforeLines="50"',
    ])
      expect(xml).toContain(attr)
  })

  it('a later edit in points replaces the characters', async () => {
    const { editor, parsed } = await openEditor()
    await ops(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [1] }, indentFirstLine: '2ch' },
      { op: 'setParagraphFormat', target: { blockIndexes: [1] }, indentFirstLine: '36pt' },
    ])
    expect(editor.state.doc.child(1).attrs.paraUnits).toBeNull()
    const reparsed = await saveAndReparse(editor, parsed)
    expect(reparsed.internal.documentXml).not.toContain('w:firstLineChars="200"')
    expect(reparsed.blocks[1].format?.indentFirstLine).toBe(720)
  })

  it('a word typed in a paragraph with units of its own, its style and the defaults changes nothing else', async () => {
    const paragraph = (text: string) =>
      `<w:p><w:pPr><w:pStyle w:val="Body"/><w:spacing w:afterLines="50"/><w:ind w:rightChars="100"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
    const { xml } = saved(
      await editAndSave(
        {
          bodyXml: paragraph('one two'),
          extraStylesXml:
            '<w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:beforeLines="20"/></w:pPr></w:pPrDefault></w:docDefaults>' +
            '<w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/><w:pPr><w:spacing w:beforeLines="100"/><w:ind w:firstLineChars="200"/></w:pPr></w:style>',
        },
        (editor) => {
          expect(editor.state.doc.child(0).attrs).toMatchObject({
            spaceBefore: 240,
            spaceAfter: 120,
          })
          editor.commands.insertContentAt(4, ' new')
        },
      ),
    )
    expect(xml.replace(/ xml:space="preserve"/g, '')).toBe(`<w:body>${paragraph('one new two')}`)
  })

  it('an indent in characters set with Track Changes is rejected to the old one', async () => {
    const { editor, parsed } = await openEditor()
    Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Ann' })
    await ops(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, indentRight: '3ch' },
      { op: 'setParagraphFormat', target: { blockIndexes: [1] }, indentFirstLine: '2ch' },
    ])
    expect((await saveAndReparse(editor, parsed)).internal.documentXml).toContain(
      'w:rightChars="300"',
    )
    rejectAllRevisions(editor)
    expect(editor.state.doc.child(1).attrs).toMatchObject({
      indentFirstLine: null,
      paraUnits: null,
    })
    const xml = (await saveAndReparse(editor, parsed)).internal.documentXml
    expect(xml).toContain(ATTRS)
    expect(xml).not.toContain('w:pPrChange')
  })

  const UNITS =
    '<w:spacing w:before="240" w:beforeLines="100"/><w:ind w:firstLine="440" w:firstLineChars="200"/>'
  const text = (s: string) => `<w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t>${s}</w:t></w:r>`
  const withUnits = `<w:p><w:pPr>${UNITS}</w:pPr>${text('units')}</w:p>`
  async function edited(bodyXml: string, act: (editor: Editor) => void, stylesXml?: string) {
    const parsed = await parseDocx(await buildDocx({ bodyXml, stylesXml }))
    const { editorExtensions } = await import('@gladoffice/docs-core/editor/extensions')
    const content = blocksToPmDoc(parsed.blocks) as never
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content,
    })
    editors.push(editor)
    act(editor)
    return (await saveAndReparse(editor, parsed)).internal.documentXml
  }
  /** attributes of the paragraph that holds `word` */
  const set = (editor: Editor, word: string, attrs: Record<string, unknown>) =>
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === word)
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs }))
    })

  it('a cell, a new outline level and a tracked change keep the characters and lines beside the edit', async () => {
    const cell = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p>${text('first')}</w:p>${withUnits}</w:tc></w:tr></w:tbl><w:p/>`
    const inCell = await edited(cell, (editor) =>
      set(editor, 'first', { indentLeft: 440, paraUnits: { left: [200, 440] } }),
    )
    expect(inCell).toContain('w:leftChars="200"')
    expect(inCell).toContain(UNITS)

    const outlined = await edited(withUnits, (editor) =>
      editor.commands.command(({ tr }) => {
        const node = tr.doc.firstChild!
        const { docHeading } = editor.schema.nodes
        tr.setNodeMarkup(0, docHeading, { ...node.attrs, level: 1, outlineOnly: true })
        return true
      }),
    )
    expect(outlined).toContain('<w:outlineLvl w:val="0"/>')
    for (const attr of ['w:firstLineChars="200"', 'w:beforeLines="100"'])
      expect(outlined).toContain(attr)

    const tracked = await edited(withUnits, (editor) => {
      Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Ann' })
      set(editor, 'units', { align: 'center' })
    })
    const old = /<w:pPrChange.*?<\/w:pPrChange>/s.exec(tracked)![0]
    for (const attr of ['w:firstLineChars="200"', 'w:beforeLines="100"'])
      expect(old).toContain(attr)
  })

  it('a zero that takes away the units of a style stays with an edit of another side', async () => {
    const stylesXml =
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:before="240" w:beforeLines="100"/><w:ind w:firstLine="480" w:firstLineChars="200"/></w:pPr></w:style></w:styles>'
    const zeros =
      '<w:p><w:pPr><w:spacing w:before="120" w:beforeLines="0"/><w:ind w:firstLine="120" w:firstLineChars="0"/></w:pPr>' +
      `${text('zero')}</w:p>`
    const beside = await edited(
      zeros,
      (editor) => set(editor, 'zero', { indentRight: 300, spaceAfter: 60 }),
      stylesXml,
    )
    expect(beside).toMatch(/<w:spacing [^>]*w:beforeLines="0"/)
    expect(beside).toMatch(/<w:ind [^>]*w:firstLineChars="0"/)
    const none = await edited(
      `<w:p>${text('none')}</w:p>`,
      (editor) => set(editor, 'none', { spaceBefore: 0, paraUnits: { before: [0, 0] } }),
      stylesXml,
    )
    expect(none).toMatch(/<w:spacing [^>]*w:before="0"[^>]*w:beforeLines="0"/)
  })

  it('a left indent set in characters leaves the hanging characters of the file', async () => {
    const xml = await edited(
      `<w:p><w:pPr><w:ind w:leftChars="100" w:left="660" w:hangingChars="200" w:hanging="440"/></w:pPr>${text('hang')}</w:p>`,
      (editor) => set(editor, 'hang', { indentLeft: 880, paraUnits: { left: [400, 880] } }),
    )
    expect(xml).toMatch(/<w:ind [^>]*w:leftChars="200"[^>]*w:hangingChars="200"/)
  })

  it('characters set where the twips are the same already are saved', async () => {
    const { editor, parsed } = await openEditor(
      '<w:p><w:pPr><w:spacing w:before="240"/><w:ind w:firstLine="640"/></w:pPr>' +
        '<w:r><w:rPr><w:sz w:val="32"/></w:rPr><w:t>plain</w:t></w:r></w:p>',
    )
    await ops(editor, [
      {
        op: 'setParagraphFormat',
        target: { blockIndexes: [0] },
        indentFirstLine: '2ch',
        spaceBefore: '1line',
      },
    ])
    const xml = (await saveAndReparse(editor, parsed)).internal.documentXml
    expect(xml).toContain('w:firstLineChars="200"')
    expect(xml).toContain('w:beforeLines="100"')
  })

  it('characters on a spacing field and lines on an indent are refused', async () => {
    const { editor } = await openEditor()
    for (const bad of [{ spaceBefore: '2ch' }, { indentLeft: '1line' }, { spaceAfter: '-1line' }]) {
      const exec = await executeTool(
        editor,
        {
          id: 't',
          name: 'apply_ops',
          input: { ops: [{ op: 'setParagraphFormat', target: { blockIndexes: [1] }, ...bad }] },
        },
        NUM_IDS,
      )
      expect(exec.isError, JSON.stringify(bad)).toBe(true)
    }
  })
})
