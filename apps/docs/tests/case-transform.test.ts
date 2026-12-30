// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  applyCase,
  nextCaseMode,
  transformCase,
  type CaseMode,
} from '@gladoffice/docs-core/editor/case-transform'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { p } from './helpers/cell-file'
import { editAndSave, run, saved } from './helpers/checked-save'
import { editorEdits } from './helpers/editor-edits'

describe('transformCase', () => {
  it('toggles the case of every cased letter', () => {
    expect(transformCase('Hello World 123', 'toggle')).toBe('hELLO wORLD 123')
    expect(transformCase('éÉ ß', 'toggle')).toBe('Éé SS')
    expect(transformCase('\u4e2d\u6587 kana', 'toggle')).toBe('\u4e2d\u6587 KANA')
  })

  it('full-width converts ASCII, the space and half-width katakana', () => {
    expect(transformCase('Abc 1,2!', 'fullWidth')).toBe('Ａｂｃ　１，２！')
    // ka + voiced mark compose; a stray mark becomes the spacing dakuten
    expect(transformCase('ｶﾞﾊﾟｱｰ｡ﾞ', 'fullWidth')).toBe('ガパアー。゛')
    expect(transformCase('\u4e2d\u6587', 'fullWidth')).toBe('\u4e2d\u6587')
  })

  it('half-width is the inverse for ASCII, the space and katakana', () => {
    expect(transformCase('Ａｂｃ　１，２！', 'halfWidth')).toBe('Abc 1,2!')
    expect(transformCase('ガパアー。゛', 'halfWidth')).toBe('ｶﾞﾊﾟｱｰ｡ﾞ')
    const mixed = 'Word 2024 ｶﾞﾊﾟ!'
    expect(transformCase(transformCase(mixed, 'fullWidth'), 'halfWidth')).toBe(mixed)
  })

  it('leaves the Shift+F3 ring at lower / upper / title', () => {
    expect(nextCaseMode('hello')).toBe('upper')
    expect(nextCaseMode('HELLO')).toBe('title')
    expect(nextCaseMode('Hello')).toBe('lower')
  })
})

describe("the document's language", () => {
  const turkish = (text: string) => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
      },
    })
    // as file-load.ts sets it for a Word file whose w:rPrDefault says tr-TR
    editor.storage.listNumbering.docDefaults = { lang: 'tr-TR' }
    return editor
  }

  it.each(['the document', 'a style'])(
    "the in-app assistant's Change Case follows it: %s",
    async (by) => {
      const editor = turkish('istanbul')
      if (by === 'a style')
        Object.assign(editor.storage.listNumbering, {
          docDefaults: { lang: 'en-US' },
          styles: new Map([
            ['N', { type: 'paragraph', isDefault: true, display: { lang: 'tr-TR' } }],
          ]),
        })
      const { surface } = createDocsAgentSurface({
        getEditor: () => editor,
        getSourceGeneration: () => 1,
        edits: editorEdits(editor),
        editable: () => true,
        getNumIds: () => ({ bullet: null, ordered: null }),
      })
      await surface.inspect({})
      await surface.beginRun({ runId: 'r', attachmentIds: [] })
      const ops = [{ op: 'changeCase', target: { blockIndexes: [0] }, mode: 'upper' }]
      await surface.execute({ runId: 'r', call: { id: 't', name: 'apply_ops', input: { ops } } })
      expect(editor.state.doc.textContent).toBe('İSTANBUL')
      editor.destroy()
    },
  )

  it('a text box or a header, an editor of its own, follows it too', () => {
    const main = turkish('ana metin')
    const header = mountHfEditor(document.createElement('div'), {
      value: { text: 'istanbul', pageNumber: false },
      pageNo: '1',
      pageTotal: '1',
      spellcheck: false,
      onCommit: () => {},
      onExit: () => {},
    })
    const sub = header.editor as Editor
    sub.commands.selectAll()
    applyCase(sub, 'upper', main)
    expect(sub.state.doc.textContent).toBe('İSTANBUL')
    header.discard()
    main.destroy()
  })
})

describe('applyCase', () => {
  it('follows the language of a character or paragraph style of a Word file', async () => {
    const style = (type: string, id: string, rest: string) =>
      `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${id}"/>${rest}</w:style>`
    const lang = (tag: string) => `<w:rPr><w:lang w:val="${tag}"/></w:rPr>`
    const styled = (id: string) =>
      `<w:r><w:rPr><w:rStyle w:val="${id}"/></w:rPr><w:t xml:space="preserve">ilk </w:t></w:r>`
    const bytes = await buildDocx({
      bodyXml:
        p('<w:pPr><w:pStyle w:val="TrChild"/></w:pPr>' + run('ilk ') + styled('En')) +
        p(run('ilk ') + styled('Az')),
      extraStylesXml:
        style('paragraph', 'Tr', lang('tr-TR')) +
        style('paragraph', 'TrChild', '<w:basedOn w:val="Tr"/>') +
        style('character', 'En', lang('en-US')) +
        style('character', 'Az', lang('az-Latn-AZ')),
    })
    const { xml } = saved(
      await editAndSave(bytes, (editor, { styles, docDefaults }) => {
        Object.assign(editor.storage.listNumbering, { styles, docDefaults })
        editor.commands.selectAll()
        applyCase(editor, 'upper')
      }),
    )
    expect(xml.replace(/<[^>]*>/g, '')).toBe('İLK ILK ILK İLK ')
  })

  it("follows the run's language, else the document's, in Turkish and Azeri", () => {
    const run = (text: string, tag: string) => ({
      type: 'text',
      text,
      marks: [
        {
          type: 'docTextStyle',
          attrs: { rawRPr: `<w:rPr><w:lang w:eastAsia="ja-JP" w:val="${tag}"/></w:rPr>` },
        },
      ],
    })
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [
              run('istanbul ', 'tr-TR'),
              run('ilk ', 'en-US'),
              { type: 'text', text: 'ılık' },
            ],
          },
        ],
      },
    })
    const change = (mode: 'upper' | 'lower' | 'title' | 'toggle') => {
      editor.commands.selectAll()
      applyCase(editor, mode)
      return editor.state.doc.textContent
    }
    expect(change('upper')).toBe('İSTANBUL ILK ILIK')
    editor.storage.listNumbering.docDefaults = { lang: 'az-Latn-AZ' }
    expect(change('lower')).toBe('istanbul ilk ılık')
    expect(change('title')).toBe('İstanbul Ilk Ilık')
    expect(change('toggle')).toBe('iSTANBUL iLK ıLIK')
    editor.destroy()
  })

  it.each<[string, CaseMode, string[], string]>([
    [
      'a sentence',
      'sentence',
      ['this is ', 'bold', ' text. and', ' on'],
      'This is bold text. And on',
    ],
    ['a word', 'title', ['h', 'ello wo', 'rld'], 'Hello World'],
    ['the last letter', 'lower', ['ΟΔΟ', 'Σ ', 'ΟΔΟΣ'], 'οδος οδος'],
    ['a letter that grows', 'title', ['ßa', 'b ', 'ßa'], 'SSab SSa'],
    ['a kana and its mark', 'fullWidth', ['ｶ', 'ﾞ', 'ｱ'], 'ガア'],
  ])('reads %s across the runs it is in', (_, mode, texts, expected) => {
    // every other run bold, a footnote's mark after the first
    const runs = texts.map((text, i) => ({
      type: 'text',
      text,
      marks: i % 2 ? [{ type: 'bold' }] : [],
    }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [runs[0]!, { type: 'docNoteRef', attrs: { id: '2' } }, ...runs.slice(1)],
          },
        ],
      },
    })
    editor.commands.selectAll()
    applyCase(editor, mode)
    expect(editor.state.doc.textContent).toBe(expected)
    editor.destroy()
  })

  it('starts again after a line break and leaves tracked deletions as they were deleted', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [
              { type: 'text', text: 'one ' },
              { type: 'text', text: 'struck. ', marks: [{ type: 'del', attrs: { author: 'A' } }] },
              { type: 'text', text: 'two' },
              { type: 'hardBreak' },
              { type: 'text', text: 'three' },
            ],
          },
        ],
      },
    })
    editor.commands.selectAll()
    applyCase(editor, 'sentence')
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '|')).toBe(
      'One struck. two|Three',
    )
    editor.destroy()
  })

  it('rewrites only the selected run and keeps the selection', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [
              { type: 'text', text: 'Keep ' },
              { type: 'text', text: 'Toggle Me', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      },
    })
    const from = 6
    const to = from + 'Toggle Me'.length
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    )
    expect(applyCase(editor, 'toggle')).toBe(true)
    expect(editor.state.doc.textContent).toBe('Keep tOGGLE mE')
    expect(editor.state.selection.from).toBe(from)
    expect(editor.state.selection.to).toBe(to)
    expect(editor.state.doc.textBetween(from, to)).toBe('tOGGLE mE')
    let bold = false
    editor.state.doc.nodesBetween(from, to, (node) => {
      if (node.isText) bold = node.marks.some((mark) => mark.type.name === 'bold')
    })
    expect(bold).toBe(true)
    editor.destroy()
  })
})
