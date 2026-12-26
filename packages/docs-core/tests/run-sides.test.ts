// SPDX-License-Identifier: Apache-2.0
// Right-to-left text in Docs, typed, pasted or written by a tool, is marked as Word marks it
// (docs/spec/docs-direction-controls-ui.md, Runs by script).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import type { Node as PmNode } from '@tiptap/pm/model'
import { buildBlankDocx, parseDocx, saveDocx, type SaveOptions } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { insertBlocksAfter, parseHtmlFragment, replaceBlockRange } from '../src/ai/protocol'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { executeOps } from '../src/ai/ops'
import { setParagraphDirection, withSides } from '../src/editor/direction'
import { blocksToPmDoc, pmDocToSavePlan } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'
import { hfDocJson, hfSubExtensions, hfValueFromDoc } from '../src/editor/hf-editor'
import { applyHfText } from '../src/editor/hf-text'

it('a long Markdown document is marked without a version of it for each paragraph', () => {
  const content = Array.from({ length: 40 }, () => ({
    type: 'docParagraph',
    attrs: { bidiInferred: true },
    content: [{ type: 'text', text: 'שלום ABC עולם' }],
  }))
  const editor = new Editor({ extensions: editorExtensions, content: { type: 'doc', content } })
  const steps = vi.spyOn(Transform.prototype, 'maybeStep')
  const sided = withSides(editor.state.doc)
  const contexts = steps.mock.contexts as Transform[]
  const versions = Math.max(...contexts.map(({ docs }) => docs.length))
  steps.mockRestore()
  expect(versions).toBeLessThan(5)
  expect(sided.childCount).toBe(40)
  expect(sided.lastChild!.attrs).toMatchObject({ bidi: true, bidiInferred: false })
  expect(sided.lastChild!.childCount).toBe(3)
  editor.destroy()
})

const ARABIC = 'العقد مع شركة ABC Ltd. بقيمة 1500 جنيه يبدأ في 24/12/2026.'
const HEBREW = 'קניתי iPhone 15 (Pro Max) ב-24.12.2026 באתר https://example.com/a.'
const PERSIAN = 'شرکت ABC (Tehran) در سال ۱۴۰۵ با ۵۰٪ سود [ref 12] آغاز شد'
/** what is not right to left in each */
const LATIN = new Map([
  [ARABIC, ['ABC Ltd']],
  [HEBREW, ['iPhone 15 (Pro Max)', 'https://example.com/a']],
  [PERSIAN, ['ABC (Tehran)', 'ref 12']],
])

const open: Editor[] = []
function editorOf(content: unknown, extensions = editorExtensions): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions,
    content: content as never,
  })
  open.push(editor)
  return editor
}
afterEach(() => {
  for (const editor of open.splice(0)) editor.destroy()
})

const blank = (type = 'docParagraph', attrs = {}) =>
  editorOf({ type: 'doc', content: [{ type, attrs }] })

/** one transaction a character, as the keyboard makes them */
function type(editor: Editor, text: string): void {
  for (const char of text) editor.view.dispatch(editor.state.tr.insertText(char))
}

const blocks = (editor: Editor): PmNode[] => {
  const found: PmNode[] = []
  editor.state.doc.descendants((node) => {
    if (node.isTextblock) found.push(node)
    return !node.isTextblock
  })
  return found
}

/** the texts of a paragraph's left-to-right runs; the others are w:rtl */
const latin = (node: PmNode): string[] => {
  const found: string[] = []
  node.forEach((child) => {
    if (!child.marks.some((mark) => mark.attrs.rtl === true)) found.push(child.text!)
  })
  return found
}

async function saved(
  editor: Editor,
  options: SaveOptions = {},
  opened?: Awaited<ReturnType<typeof parseDocx>>,
) {
  const parsed = opened ?? (await parseDocx(await buildBlankDocx({ wordDefaults: true })))
  const plan = pmDocToSavePlan(editor.getJSON() as never, parsed.blocks)
  const bytes = await saveDocx(parsed, plan.saveBlocks, options)
  const files = unzipSync(bytes)
  const reopened = await parseDocx(bytes)
  return {
    xml: (part: string) => strFromU8(files[`word/${part}.xml`]!),
    parsed: reopened,
    again: editorOf(blocksToPmDoc(reopened.blocks)),
  }
}

/** the texts of a part's runs without w:rtl */
const latinXml = (xml: string): string[] =>
  [...xml.matchAll(/<w:r>(.*?)<\/w:r>/g)]
    .filter(([, run]) => !run!.includes('<w:rtl/>') && run!.includes('<w:t'))
    .map(([, run]) => run!.replace(/<[^>]+>/g, ''))
    .filter((text) => text.trim())

describe('typed right-to-left text', () => {
  it.each([...LATIN])(
    'is marked by script and opens again as it was typed: %s',
    async (text, ltr) => {
      const editor = blank()
      type(editor, text)
      expect(blocks(editor)[0]!.attrs.bidi).toBe(true)
      expect(latin(blocks(editor)[0]!)).toEqual(ltr)
      const { xml, again } = await saved(editor)
      expect(xml('document')).toContain('<w:bidi/>')
      expect(latinXml(xml('document'))).toEqual(ltr)
      expect(latin(blocks(again)[0]!)).toEqual(ltr)
      expect(blocks(again)[0]!.textContent).toBe(text)
      expect(again.view.dom.querySelector('.doc-ltr-runs')).toBeNull()
    },
  )

  it('is marked in a list item, a heading and a table cell, and the next paragraph too', async () => {
    for (const editor of [
      blank('docListItem', { kind: 'bullet', numId: '1', ilvl: 0 }),
      blank('docHeading', { level: 1, styleId: 'Heading1' }),
      editorOf('<table><tbody><tr><td><p></p></td></tr></tbody></table>'),
    ]) {
      type(editor, HEBREW)
      expect(latin(blocks(editor)[0]!)).toEqual(LATIN.get(HEBREW))
      const { xml, again } = await saved(editor)
      expect(latinXml(xml('document'))).toEqual(LATIN.get(HEBREW))
      expect(latin(blocks(again)[0]!)).toEqual(LATIN.get(HEBREW))
    }
    const editor = blank()
    type(editor, HEBREW)
    editor.commands.splitBlock()
    type(editor, 'Plain text')
    expect(latin(blocks(editor)[1]!)).toEqual(['Plain text'])
    expect(blocks(editor)[1]!.firstChild!.marks).toEqual([])
    expect(blocks(editor)[1]!.attrs.bidi).toBe(false)
  })

  it('a Hebrew word in a left-to-right paragraph is its one right-to-left run', () => {
    const editor = blank()
    type(editor, 'The word שלום עולם means hello.')
    expect(blocks(editor)[0]!.attrs.bidi).toBe(false)
    expect(latin(blocks(editor)[0]!)).toEqual(['The word ', ' means hello.'])
  })

  it('goes back in one Undo with the typing', () => {
    const editor = blank()
    const before = editor.state.doc
    type(editor, 'שלום ABC.')
    editor.commands.undo()
    expect(editor.state.doc.eq(before)).toBe(true)
    editor.commands.redo()
    expect(latin(blocks(editor)[0]!)).toEqual(['ABC'])
  })

  it('Undo leaves no mark behind, in the text beside it and after a pause neither', () => {
    // the bracket and the spaces of the text that was there are marked anew by what is typed
    const editor = editorOf({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { bidi: true },
          content: [{ type: 'text', text: 'ABC (): 12' }],
        },
      ],
    })
    const states = [editor.state.doc]
    editor.commands.setTextSelection(6)
    for (const part of ['שלום', ' DEF', ' עולם 5.']) {
      type(editor, part)
      states.push(editor.state.doc)
      // as a pause does: what is typed next is an Undo step of its own
      editor.view.dispatch(closeHistory(editor.state.tr))
    }
    expect(latin(blocks(editor)[0]!)).toContain('DEF')
    for (const doc of states.slice(0, -1).reverse()) {
      editor.commands.undo()
      expect(editor.state.doc.toJSON()).toEqual(doc.toJSON())
    }
    expect(editor.can().undo()).toBe(false)
    for (const doc of states.slice(1)) {
      editor.commands.redo()
      expect(editor.state.doc.toJSON()).toEqual(doc.toJSON())
    }
  })

  it('stays marked when its formatting is cleared, and turns with its paragraph', () => {
    const editor = blank()
    type(editor, 'שלום ABC.')
    editor.chain().selectAll().setMark('bold').unsetAllMarks().run()
    expect(latin(blocks(editor)[0]!)).toEqual(['ABC'])
    setParagraphDirection(editor, 'ltr')
    expect(latin(blocks(editor)[0]!)).toEqual([' ABC.'])
  })

  it('a bold right-to-left run and a heading stay bold', async () => {
    const editor = blank('docHeading', { level: 1, styleId: 'Heading1' })
    type(editor, 'כותרת')
    editor.commands.splitBlock()
    editor.commands.setNode('docParagraph')
    editor.commands.setMark('bold')
    type(editor, 'שלום')
    const { again } = await saved(editor)
    const [heading, bold] = blocks(again).map((node) => node.firstChild!)
    expect(heading!.marks.some((mark) => mark.attrs.boldOff)).toBe(false)
    expect(bold!.marks.some((mark) => mark.type.name === 'bold')).toBe(true)
  })
})

describe('text put in as a whole', () => {
  it('an assistant block and a pasted one are marked, and w:bidi is written', async () => {
    const editor = blank()
    const html = `<p>${ARABIC}</p><ul><li>${HEBREW}</li></ul><table><tr><td>${PERSIAN}</td></tr></table>`
    insertBlocksAfter(editor, 0, parseHtmlFragment(html, { bullet: '1', ordered: '2' }))
    // between the empty paragraph and the one below the table
    const given = blocks(editor).slice(1, 4)
    expect(given.map(latin)).toEqual([...LATIN.values()])
    expect(given.map((node) => node.attrs.bidi)).toEqual([true, true, true])
    const { xml } = await saved(editor)
    expect(latinXml(xml('document'))).toEqual([...LATIN.values()].flat())

    const pasted = blank()
    // jsdom has no ClipboardEvent
    pasted.view.pasteHTML(`<p>${ARABIC}</p><p>${HEBREW}</p>`, new Event('paste') as ClipboardEvent)
    expect(blocks(pasted).map(latin)).toEqual([LATIN.get(ARABIC), LATIN.get(HEBREW)])
    expect(blocks(pasted).map((node) => node.attrs.bidi)).toEqual([true, true])
  })

  it('a table after a right-to-left paragraph begins at the right', async () => {
    const table = '<table><tr><td>A</td><td>B</td></tr></table>'
    const sides = (editor: Editor) =>
      editor.state.doc.content.content
        .filter((node) => node.type.name === 'docTable')
        .map((node) => node.attrs.bidiVisual)
    const editor = blank()
    const html = `${table}<p>${ARABIC}</p>${table}<p>English</p>${table}`
    insertBlocksAfter(editor, 0, parseHtmlFragment(html, { bullet: '1', ordered: '2' }))
    expect(sides(editor)).toEqual([false, true, false])
    expect(sides((await saved(editor)).again)).toEqual([false, true, false])
    const beside = editorOf({
      type: 'doc',
      content: [{ type: 'docParagraph', attrs: { bidi: true } }],
    })
    insertBlocksAfter(beside, 0, parseHtmlFragment(table, { bullet: '1', ordered: '2' }))
    expect(sides(beside)).toEqual([true])
    insertBlocksAfter(beside, 1, parseHtmlFragment(table, { bullet: '1', ordered: '2' }))
    expect(sides(beside)).toEqual([true, true])
  })

  it('a table that replaces a right-to-left paragraph at the start begins at the right', () => {
    const table = parseHtmlFragment('<table><tr><td>A</td></tr></table>', {
      bullet: '1',
      ordered: '2',
    })
    for (const bidi of [true, false]) {
      const editor = editorOf({
        type: 'doc',
        content: [{ type: 'docParagraph', attrs: { bidi } }, { type: 'docParagraph' }],
      })
      replaceBlockRange(editor, 0, 0, table)
      expect(editor.state.doc.firstChild!.attrs.bidiVisual).toBe(bidi)
    }
  })

  it('text typed inside a field is marked with its whole result', () => {
    const field = { type: 'instrField', attrs: { instr: 'DOCPROPERTY Title' } }
    const editor = editorOf({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { bidi: true },
          content: [{ type: 'text', text: 'שלום עולם', marks: [field] }],
        },
      ],
    })
    editor.commands.setTextSelection(4)
    type(editor, 'ש')
    const paragraph = blocks(editor)[0]!
    expect(paragraph.childCount).toBe(1)
    expect(latin(paragraph)).toEqual([])
  })

  it('a replaced word is marked, and a block that only moves is not', async () => {
    await loadMoreOps()
    const editor = editorOf(`<p>${'שלום'} ABC</p><p>one two</p>`)
    expect(latin(blocks(editor)[0]!)).toEqual(['שלום ABC'])
    executeOps(editor, [{ op: 'findReplace', find: 'two', replace: 'שתיים' }])
    expect(latin(blocks(editor)[1]!)).toEqual(['one '])
    const [first] = blocks(editor)
    const { tr } = editor.state
    editor.view.dispatch(tr.delete(0, first!.nodeSize).insert(tr.doc.content.size, first!))
    expect(latin(blocks(editor)[1]!)).toEqual(['שלום ABC'])
  })

  it('a field keeps its result in one run', () => {
    const editor = blank()
    type(editor, 'היום ')
    editor.commands.insertContent({
      type: 'text',
      text: '24 Dec, 24 דצמבר',
      marks: [{ type: 'instrField', attrs: { instr: 'DATE' } }],
    })
    const fields: string[] = []
    blocks(editor)[0]!.forEach((node) => {
      if (node.marks.some((mark) => mark.type.name === 'instrField')) fields.push(node.text!)
    })
    expect(fields).toEqual(['24 Dec, 24 דצמבר'])
  })

  it('a field beside typed text keeps its result as it was', () => {
    const marks = [{ type: 'instrField', attrs: { instr: 'DATE' } }]
    const editor = editorOf({
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: '3 Jan', marks }] }],
    })
    editor.view.dispatch(editor.state.tr.insertText('שלום', 1).removeMark(1, 5))
    const found: [string, string[]][] = []
    blocks(editor)[0]!.forEach((node) =>
      found.push([node.text!, node.marks.map((mark) => mark.type.name)]),
    )
    expect(found).toEqual([
      ['שלום', ['docTextStyle']],
      ['3 Jan', ['instrField']],
    ])
  })
})

it.each(['25-rtl-arabic-hebrew', '26-mixed-scripts'])(
  'a file opened and saved without an edit, or after its Undo, keeps every byte: %s',
  async (name) => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, `../../../fixtures/docs/${name}.docx`)),
    )
    const parsed = await parseDocx(bytes)
    const editor = blank()
    // as the app and the CLI load it
    editor
      .chain()
      .setMeta('addToHistory', false)
      .setContent(blocksToPmDoc(parsed.blocks) as never)
      .run()
    const save = async () => {
      const doc = editor.getJSON() as never
      const { saveBlocks } = pmDocToSavePlan(doc, parsed.blocks, parsed.extras.elements)
      return Buffer.from(await saveDocx(parsed, saveBlocks)).equals(Buffer.from(bytes))
    }
    expect(await save()).toBe(true)
    editor.commands.setTextSelection(3)
    type(editor, 'שלום ABC')
    expect(await save()).toBe(false)
    editor.commands.undo()
    expect(await save()).toBe(true)
  },
)

it("an opened file's runs stay as they are but where text is typed", async () => {
  const text = 'שלום ABC עולם'
  const unmarked = editorOf({
    type: 'doc',
    content: [{ type: 'docParagraph', attrs: { bidi: true }, content: [{ type: 'text', text }] }],
  })
  const file = await saved(unmarked)
  expect(latinXml(file.xml('document'))).toEqual([text])
  const editor = file.again
  const wrap = editor.view.dom.querySelector('.doc-ltr-runs')!
  const marked = () => !!wrap.querySelector('[data-rtl]')
  editor.commands.setTextSelection({ from: 6, to: 9 })
  editor.commands.setMark('bold')
  expect(marked()).toBe(false)
  editor.commands.undo()
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)).insertText('ש'),
  )
  expect(marked()).toBe(true)
  const { xml } = await saved(editor, {}, file.parsed)
  expect(latinXml(xml('document'))).toEqual([text])
  expect(xml('document')).toMatch(/<w:rtl\/><\/w:rPr><w:t[^>]*>ש</)
})

it('new text is left alone while an input method composes, and marked after it', () => {
  const editor = blank()
  Object.defineProperty(editor.view, 'composing', { configurable: true, value: true })
  type(editor, 'שלום AB')
  expect(blocks(editor)[0]!.childCount).toBe(1)
  expect(blocks(editor)[0]!.attrs.bidi).toBe(false)
  Object.defineProperty(editor.view, 'composing', { configurable: true, value: false })
  editor.view.dispatch(editor.state.tr)
  expect(blocks(editor)[0]!.attrs.bidi).toBe(true)
  expect(latin(blocks(editor)[0]!)).toEqual(['AB'])
})

describe('beside the body', () => {
  it('a header typed in and one a tool wrote are marked and written', async () => {
    const editor = editorOf(hfDocJson({ text: '' }), hfSubExtensions)
    type(editor, ARABIC)
    const typed = hfValueFromDoc(editor.getJSON() as never, { text: '' })
    const written = applyHfText(null, ARABIC)
    for (const header of [typed, written]) {
      expect(header.paras![0]!.bidi).toBe(true)
      const { xml } = await saved(blank(), { header } as SaveOptions)
      const part = xml('header1')
      expect(part).toContain('<w:bidi/>')
      expect(latinXml(part)).toEqual(LATIN.get(ARABIC))
    }
    expect(applyHfText(written, 'Plain').paras![0]).toMatchObject({
      bidi: false,
      runs: [{ text: 'Plain' }],
    })
  })
})
