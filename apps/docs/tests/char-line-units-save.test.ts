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

async function openEditor() {
  const { editorExtensions } = await import('@gladoffice/docs-core/editor/extensions')
  const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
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
