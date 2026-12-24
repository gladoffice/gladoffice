// SPDX-License-Identifier: Apache-2.0
// Reference-manager citations (Zotero, EndNote, Mendeley, Citavi) open as their cached
// result and save with every field code byte (docs/spec/docs-citation-fields.md).
import { Editor } from '@tiptap/core'
import type { Node as PmNodeType } from '@tiptap/pm/model'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { TABLE_TRAILING_SKIP, editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  CITATION_FIXTURE,
  CITATION_FIXTURE_ALL,
  citationFields,
  citationFixtureDocx,
  citationKind,
  pluginProperties,
} from '../../../tools/corpus/citation-fields.mjs'
import { cleanPastedHtml } from '../src/renderer/paste-html-cleanup'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

type Parsed = Awaited<ReturnType<typeof parseDocx>>

async function open(
  allPlugins = false,
  bytes: Uint8Array = citationFixtureDocx({ allPlugins }),
): Promise<{ parsed: Parsed; editor: Editor; bytes: Uint8Array }> {
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor
    .chain()
    .setMeta(TABLE_TRAILING_SKIP, true)
    .setContent(blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never)
    .run()
  return { parsed, editor, bytes }
}

async function save(editor: Editor, parsed: Parsed) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const entries = unzipSync(await saveDocx(parsed, plan.saveBlocks))
  return {
    fields: citationFields(strFromU8(entries['word/document.xml']!)),
    props: pluginProperties(strFromU8(entries['docProps/custom.xml']!)),
    xml: strFromU8(entries['word/document.xml']!),
  }
}

const original = (allPlugins = false) => {
  const entries = unzipSync(citationFixtureDocx({ allPlugins }))
  return {
    fields: citationFields(strFromU8(entries['word/document.xml']!)),
    props: pluginProperties(strFromU8(entries['docProps/custom.xml']!)),
  }
}

/** the paragraph whose text starts with `start`: its position and node */
function paragraph(doc: PmNodeType, start: string): { pos: number; node: PmNodeType } {
  let found: { pos: number; node: PmNodeType } | null = null
  doc.forEach((node, pos) => {
    if (!found && node.isTextblock && node.textContent.startsWith(start)) found = { pos, node }
  })
  if (!found) throw new Error(`no paragraph starts with ${start}`)
  return found
}

/** document position of `text` inside the paragraph that starts with `start` */
function positionOf(doc: PmNodeType, start: string, text: string): number {
  const { pos, node } = paragraph(doc, start)
  return pos + 1 + node.textContent.indexOf(text)
}

/** the marks of the text at `pos` */
const marksAt = (editor: Editor, pos: number) => editor.state.doc.resolve(pos + 1).marks()

describe('plugin citation fields', () => {
  it('the fixture holds five citation fields and two ZOTERO_PREF properties', () => {
    const { fields, props } = original()
    expect(fields.map((f) => /ADDIN (\S+)/.exec(f.instr)?.[1])).toEqual([
      'ZOTERO_ITEM',
      'EN.CITE',
      'ZOTERO_ITEM',
      'ZOTERO_BIBL',
      'EN.REFLIST',
    ])
    expect(Object.keys(props)).toEqual(['ZOTERO_PREF_1', 'ZOTERO_PREF_2'])
  })

  it('every citation opens as editable text showing its cached result', async () => {
    const { editor } = await open()
    try {
      const texts: string[] = []
      editor.state.doc.forEach((node) => {
        expect(node.type.name).toBe('docParagraph')
        texts.push(node.textContent)
      })
      expect(texts).toEqual(CITATION_FIXTURE)
    } finally {
      editor.destroy()
    }
  })

  it('a save without edits keeps every field code, result and plugin property', async () => {
    const { editor, parsed } = await open()
    try {
      expect(await save(editor, parsed)).toMatchObject(original())
    } finally {
      editor.destroy()
    }
  })

  it('typing beside a citation in its paragraph keeps every field code', async () => {
    const { editor, parsed } = await open()
    try {
      const was = original()
      for (const start of ['Zotero says', 'EndNote says', 'Split code', 'Doe, J.', 'Doe J.']) {
        const { pos } = paragraph(editor.state.doc, start)
        editor.view.dispatch(editor.state.tr.insert(pos + 1, editor.schema.text('New ')))
      }
      const now = await save(editor, parsed)
      expect(now.props).toEqual(was.props)
      expect(now.fields.map((f) => f.code)).toEqual(was.fields.map((f) => f.code))
      expect(now.fields.map((f) => f.result)).toEqual(was.fields.map((f) => f.result))
    } finally {
      editor.destroy()
    }
  })

  it('typing inside a citation keeps its field code and changes only its result', async () => {
    const { editor, parsed } = await open()
    try {
      const was = original()
      const edits: Array<[string, string]> = [
        ['Zotero says', 'Doe'],
        ['EndNote says', 'Doe 2020'],
        ['Split code', 'Doe'],
        ['Doe, J.', 'Fields'],
        ['Doe J.', 'Fields'],
      ]
      for (const [start, inside] of edits) {
        const pos = positionOf(editor.state.doc, start, inside) + 1
        editor.view.dispatch(
          editor.state.tr.insert(pos, editor.schema.text('X', marksAt(editor, pos))),
        )
      }
      const now = await save(editor, parsed)
      expect(now.fields.map((f) => f.code)).toEqual(was.fields.map((f) => f.code))
      expect(now.fields.map((f) => f.result)).toEqual([
        '(DXoe, 2020)',
        '(DXoe 2020)',
        '(DXoe, 2020)',
        'Doe, J. (2020). FXields & codes.\nRoe, R. (2019). Second entry.',
        'Doe J. 2020. FXields and codes.\nRoe R. 2019. Second entry.',
      ])
      expect(now.props).toEqual(was.props)
    } finally {
      editor.destroy()
    }
  })

  it('a note marked in a citation is kept once, after it, through an edit of its paragraph', async () => {
    const zip = unzipSync(citationFixtureDocx())
    const xml = strFromU8(zip['word/document.xml']!)
    const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    expect(xml).toContain(end)
    zip['word/document.xml'] = strToU8(
      xml.replace(end, `<w:r><w:footnoteReference w:id="2"/></w:r>${end}`),
    )
    const { editor, parsed } = await open(false, zipSync(zip))
    try {
      const { pos, node } = paragraph(editor.state.doc, 'Zotero says')
      const inline: string[] = []
      node.forEach((child) => inline.push(child.text ?? child.type.name))
      expect(inline[inline.indexOf('docNoteRef') - 1]).toBe('(Doe, 2020)')
      editor.view.dispatch(editor.state.tr.insert(pos + 1, editor.schema.text('New ')))
      const saved = await save(editor, parsed)
      expect(saved.xml.match(/<w:footnoteReference /g)).toHaveLength(1)
      expect(saved.fields.map((f) => f.code)).toEqual(original().fields.map((f) => f.code))
      expect(saved.fields.map((f) => f.result)).toEqual(original().fields.map((f) => f.result))
    } finally {
      editor.destroy()
    }
  })

  it('a citation without a separate character stays a protected block', async () => {
    const entries = unzipSync(citationFixtureDocx())
    const xml = strFromU8(entries['word/document.xml']!)
    // the first citation loses its separate character: its code runs on to the end
    const broken = xml.replace('<w:r><w:fldChar w:fldCharType="separate"/></w:r>', '')
    entries['word/document.xml'] = strToU8(broken)
    const parsed = await parseDocx(zipSync(entries))
    const types = parsed.blocks.filter((b) => !b.hidden).map((b) => b.type)
    expect(types[1]).toBe('passthrough')
    expect(types.filter((t) => t === 'passthrough')).toHaveLength(1)
  })

  it('a bibliography ending in a paragraph with a picture saves unchanged', async () => {
    const entries = unzipSync(citationFixtureDocx())
    const xml = strFromU8(entries['word/document.xml']!)
    // EN.REFLIST ends at the start of the next paragraph, a caption with a picture (as in
    // Geoscience Australia's Rec2018_001): that paragraph is not built as plain text
    const picture =
      '<w:r><w:drawing><wp:inline><wp:extent cx="91440" cy="91440"/><wp:docPr id="9" name="P"/></wp:inline></w:drawing></w:r>'
    entries['word/document.xml'] = strToU8(
      xml
        .replace('<w:p><w:r><w:t xml:space="preserve">Closing paragraph.</w:t></w:r></w:p>', '')
        .replace(
          '<w:bookmarkEnd w:id="2"/><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
          '<w:bookmarkEnd w:id="2"/></w:p><w:p><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
            '<w:r><w:t xml:space="preserve">Closing paragraph.</w:t></w:r>' +
            picture +
            '</w:p>',
        ),
    )
    const bytes = zipSync(entries)
    const was = citationFields(strFromU8(entries['word/document.xml']!))
    const parsed = await parseDocx(bytes)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    try {
      editor
        .chain()
        .setMeta(TABLE_TRAILING_SKIP, true)
        .setContent(
          blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
        )
        .run()
      expect((await save(editor, parsed)).fields).toEqual(was)
      const { pos } = paragraph(editor.state.doc, 'Roe R.')
      editor.view.dispatch(editor.state.tr.insert(pos + 1, editor.schema.text('New ')))
      // the protected first and last paragraphs keep the code; the entry typed in is the result
      const now = (await save(editor, parsed)).fields
      expect(now.map((f) => f.code)).toEqual(was.map((f) => f.code))
      expect(now.map((f) => f.result)).toEqual(
        was.map((f) => f.result.replace('\nRoe R.', '\nNew Roe R.')),
      )
    } finally {
      editor.destroy()
    }
  })

  it('an EndNote citation keeps its link to the reference list', async () => {
    const { editor, parsed } = await open()
    try {
      const { pos } = paragraph(editor.state.doc, 'EndNote says')
      editor.view.dispatch(editor.state.tr.insert(pos + 1, editor.schema.text('New ')))
      const { xml } = await save(editor, parsed)
      expect(xml).toMatch(/<w:hyperlink [^>]*w:anchor="_ENREF_1"/)
      expect(xml).toContain('w:name="_ENREF_1"')
    } finally {
      editor.destroy()
    }
  })

  it('Mendeley and Citavi citations open as their result and keep every code through edits', async () => {
    const { editor, parsed } = await open(true)
    try {
      const texts: string[] = []
      editor.state.doc.forEach((node) => texts.push(node.textContent))
      expect(texts).toEqual(CITATION_FIXTURE_ALL)
      const was = original(true)
      expect(was.fields.map((f) => citationKind(f.instr))).toEqual([
        'ZOTERO_ITEM',
        'EN.CITE',
        'ZOTERO_ITEM',
        'CSL_CITATION',
        'CitaviPlaceholder',
        'ZOTERO_BIBL',
        'EN.REFLIST',
        'Mendeley',
      ])
      expect(Object.keys(was.props)).toContain('Mendeley Document_1')
      expect(await save(editor, parsed)).toMatchObject(was)
      for (const start of ['Mendeley says', 'Citavi says', 'Roe, R. (2019). Mendeley']) {
        const { pos } = paragraph(editor.state.doc, start)
        editor.view.dispatch(editor.state.tr.insert(pos + 1, editor.schema.text('New ')))
      }
      for (const [start, inside] of [
        ['New Mendeley says', 'Roe, 2019'],
        ['New Citavi says', 'Poe'],
      ] as const) {
        const pos = positionOf(editor.state.doc, start, inside) + 1
        editor.view.dispatch(
          editor.state.tr.insert(pos, editor.schema.text('X', marksAt(editor, pos))),
        )
      }
      const now = await save(editor, parsed)
      expect(now.props).toEqual(was.props)
      expect(now.fields.map((f) => f.code)).toEqual(was.fields.map((f) => f.code))
      expect(now.fields.map((f) => f.result).filter((r) => r.includes('X'))).toEqual([
        '(RXoe, 2019)',
        '(PXoe, 2018)',
      ])
    } finally {
      editor.destroy()
    }
  })

  it('a citation copied and pasted inside the editor keeps its code', async () => {
    const { editor, parsed } = await open()
    // the document editor's own paste cleanup
    editor.view.setProps({ transformPastedHTML: (html) => cleanPastedHtml(html) })
    try {
      const was = original()
      const copyPaste = (start: string, text: string) => {
        const from = positionOf(editor.state.doc, start, text)
        const slice = editor.state.doc.slice(from, from + text.length)
        const html = editor.view.serializeForClipboard(slice).dom.innerHTML
        const { pos, node } = paragraph(editor.state.doc, 'Closing')
        editor.commands.setTextSelection(pos + 1 + node.content.size)
        editor.view.pasteHTML(html)
      }
      copyPaste('Zotero says', '(Doe, 2020)')
      copyPaste('EndNote says', '(Doe 2020)')
      const now = await save(editor, parsed)
      const zotero = was.fields.find((f) => citationKind(f.instr) === 'ZOTERO_ITEM')!
      const endNote = was.fields.find((f) => citationKind(f.instr) === 'EN.CITE')!
      expect(now.fields.map((f) => f.code)).toEqual([
        ...was.fields.map((f) => f.code),
        zotero.code,
        endNote.code,
      ])
      expect(now.fields.slice(-2).map((f) => f.result)).toEqual(['(Doe, 2020)', '(Doe 2020)'])
      expect(now.props).toEqual(was.props)
    } finally {
      editor.destroy()
    }
  })
})
