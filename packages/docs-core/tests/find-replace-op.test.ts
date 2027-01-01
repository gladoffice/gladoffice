// SPDX-License-Identifier: Apache-2.0
// findReplace with the Replace dialog's options (docs/spec/docs-shared-agent.md, Find and
// replace): whole words, Word wildcards and regular expressions, matched by the engine
// find_text and the Find panel use (editor/find.ts).
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { editNoteText } from '../src/ai/note-ops'

beforeAll(() => loadMoreOps())

function editorWith(html: string): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: html,
  })
}
const texts = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((node) => out.push(node.textContent))
  return out
}

it('whole words include combining marks on either side of a match', () => {
  for (const [prefix, mark] of [
    ['ق', 'ِ'],
    ['ב', 'ְ'],
    ['ก', 'ิ'],
    ['क', 'ि'],
  ] as const) {
    const editor = editorWith(`<p>${prefix}${mark}بل بل${mark} بل</p>`)
    executeOps(editor, [{ op: 'findReplace', find: 'بل', replace: 'لكن', wholeWord: true }])
    expect(texts(editor)).toEqual([`${prefix}${mark}بل بل${mark} لكن`])
    editor.destroy()
  }
})

it('findReplace wholeWord replaces only whole words', () => {
  const editor = editorWith('<p>cat catalog cat.</p>')
  const done = executeOps(editor, [
    { op: 'findReplace', find: 'cat', replace: 'dog', wholeWord: true },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(texts(editor)).toEqual(['dog catalog dog.'])
  editor.destroy()
})

it('whole words find Chinese and Japanese, which write no spaces between words', () => {
  const editor = editorWith('<p>使用中文版，日本語のテスト。Word文档 Words 한국어는 한국어</p>')
  for (const [find, replace] of [
    ['中文', '英文'],
    ['日本語', '中国語'],
    ['Word', 'PDF'],
    ['한국어', '영어'],
  ] as const)
    executeOps(editor, [{ op: 'findReplace', find, replace, wholeWord: true }])
  expect(texts(editor)).toEqual(['使用英文版，中国語のテスト。PDF文档 Words 한국어는 영어'])
  editor.destroy()
})

it('findReplace keeps a comment that starts inside its match', () => {
  for (const [replace, commented] of [
    ['dog', 'dog sat'],
    ['', ' sat'],
  ] as const) {
    const editor = editorWith('<p>A big cat sat down</p>')
    const { comment } = editor.schema.marks
    editor.view.dispatch(editor.state.tr.addMark(7, 14, comment!.create({ ids: '1' })))
    executeOps(editor, [{ op: 'findReplace', find: 'big cat', replace }])
    const held: string[] = []
    editor.state.doc.descendants((node) => {
      if (node.marks.some((mark) => mark.type === comment)) held.push(node.text!)
    })
    expect(held.join('')).toBe(commented)
    editor.destroy()
  }
})

it('findReplace on a selection inside a table cell changes that cell only', () => {
  for (const options of [{}, { wholeWord: true }]) {
    const editor = editorWith(
      '<table><tbody><tr><td><p>x and x</p></td><td><p>x too</p></td></tr></tbody></table>',
    )
    let first = -1
    editor.state.doc.descendants((node, pos) => {
      if (first < 0 && node.type.name === 'docParagraph') first = pos
    })
    // the selection covers the first cell's opening "x and" only
    const range = { from: first + 1, to: first + 6 }
    const done = executeOps(editor, [
      { op: 'findReplace', find: 'x', replace: 'y', target: { range }, ...options },
    ])
    expect(done.ok, JSON.stringify(done)).toBe(true)
    expect(editor.state.doc.textContent, JSON.stringify(options)).toBe('y and xx too')
    editor.destroy()
  }
})

it('target.cells reaches a merged cell from any slot, in the table the other conditions leave', () => {
  const editor = editorWith(
    '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table><p>x</p>' +
      '<table><tbody><tr><td colspan="2"><p>Costs</p></td><td><p>c</p></td><td><p>d</p></td></tr></tbody></table>',
  )
  const bold = (col: number) => {
    const target = { nodeType: 'table', containsText: 'Costs', cells: { row: 0, col } }
    const done = executeOps(editor, [{ op: 'setFont', bold: true, target }])
    expect(done.ok, JSON.stringify(done)).toBe(true)
    const out: string[] = []
    editor.state.doc.descendants((node) => {
      if (node.isText && node.marks.some((m) => m.type.name === 'bold')) out.push(node.text!)
    })
    return out
  }
  expect(bold(1)).toEqual(['Costs'])
  expect(bold(3)).toEqual(['Costs', 'd'])
  editor.destroy()
})

it.each([
  { op: 'findReplace', find: 'TBD', replace: 'done' },
  { op: 'changeCase', mode: 'lower' },
  { op: 'setFont', bold: true },
  { op: 'setParagraphFormat', align: 'center' },
])('$op refuses a selection of several table cells and changes nothing', (op) => {
  const editor = editorWith(
    '<table><tbody><tr><td><p>TBD</p></td><td><p>TBD</p></td></tr></tbody></table>',
  )
  const cells: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.spec.tableRole === 'cell') cells.push(pos)
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0]!, cells[1]!)),
  )
  const done = executeOps(editor, [{ ...op, target: { scope: 'selection' } }])
  expect(done.ok).toBe(false)
  expect(JSON.stringify(done)).toContain('several table cells')
  expect(editor.state.doc.textContent).toBe('TBDTBD')
  editor.destroy()
})

it('findReplace runs Word wildcards and regular expressions with their groups', () => {
  const editor = editorWith('<p>Lee, Ana and Kim, Bo</p><p>2024-12-07</p>')
  const done = executeOps(editor, [
    {
      op: 'findReplace',
      find: '(<[A-Z][a-z]@), ([A-Z][a-z]@>)',
      replace: '\\2 \\1',
      mode: 'wildcard',
      target: { blockIndexes: [0] },
    },
    { op: 'findReplace', find: '(\\d+)-(\\d+)-(\\d+)', replace: '$3.$2.$1', mode: 'regex' },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(texts(editor)).toEqual(['Ana Lee and Bo Kim', '07.12.2024'])
  editor.destroy()
})

it('findReplace without a mode stays literal, and a bad pattern or a paragraph mark is refused', () => {
  const editor = editorWith('<p>a.b and axb</p>')
  expect(executeOps(editor, [{ op: 'findReplace', find: 'a.b', replace: 'X' }]).ok).toBe(true)
  expect(texts(editor)).toEqual(['X and axb'])
  for (const wrong of [
    { find: '(', replace: 'y', mode: 'regex' },
    { find: 'x', replace: 'y', mode: 'fuzzy' },
    { find: 'x', replace: 'y', wholeWord: 'yes' },
    { find: 'x', replace: 'a^pb', mode: 'literal' },
  ]) {
    const refused = executeOps(editor, [{ op: 'findReplace', ...wrong }])
    expect(refused.ok, JSON.stringify(wrong)).toBe(false)
  }
  expect(texts(editor)).toEqual(['X and axb'])
  editor.destroy()
})

it('findReplace takes an accent stored as its own character, and changes exactly the letters found', () => {
  // the accent of the second word is in another run
  const html = '<p>Le caf\u00e9, le <b>cafe</b>\u0301 et la cafe\u0301ine, cafe.</p>'
  const run = (find: string, options: object) => {
    const editor = editorWith(html)
    const done = executeOps(editor, [{ op: 'findReplace', find, replace: 'th\u00e9', ...options }])
    expect(done.ok, JSON.stringify(done)).toBe(true)
    const [text] = texts(editor)
    editor.destroy()
    return text
  }
  const words = 'Le th\u00e9, le th\u00e9 et la cafe\u0301ine, cafe.'
  expect(run('caf\u00e9', { wholeWord: true })).toBe(words)
  expect(run('cafe\u0301', { wholeWord: true })).toBe(words)
  // the plain op, which names neither mode nor wholeWord, finds the same letters
  expect(run('caf\u00e9', {})).toBe('Le th\u00e9, le th\u00e9 et la th\u00e9ine, cafe.')
  expect(run('cafe', {})).toBe('Le caf\u00e9, le cafe\u0301 et la cafe\u0301ine, th\u00e9.')
  expect(run('caf\u00e9', { target: { containsText: 'cafe\u0301ine' } })).toContain('th\u00e9ine')
  expect(run('CAF\u00c9', { mode: 'literal', matchCase: false })).toBe(
    'Le th\u00e9, le th\u00e9 et la th\u00e9ine, cafe.',
  )
  // the letter alone is not the accented letter
  expect(run('cafe', { mode: 'literal' })).toBe(
    'Le caf\u00e9, le cafe\u0301 et la cafe\u0301ine, th\u00e9.',
  )
  expect(run('l(?) caf\u00e9', { mode: 'wildcard' })).toBe(
    'Le caf\u00e9, th\u00e9 et th\u00e9ine, cafe.',
  )
  // a pattern that names the characters finds them as they are stored
  expect(run('e\\u0301', { mode: 'regex' })).toBe(
    'Le caf\u00e9, le cafth\u00e9 et la cafth\u00e9ine, cafe.',
  )
  expect(run('^769', { mode: 'literal' })).toBe(
    'Le caf\u00e9, le cafeth\u00e9 et la cafeth\u00e9ine, cafe.',
  )
})

it('a note edit takes an accent stored as its own character', () => {
  const text = 'Le cafe\u0301, cafe'
  const richParas = [[{ text: 'Le cafe' }, { text: '\u0301, cafe' }]]
  const { note, count } = editNoteText({ id: '1', text, richParas }, 'caf\u00e9', 'th\u00e9')
  expect([count, note.text]).toEqual([1, 'Le th\u00e9, cafe'])
  expect(note.richParas![0]!.map((r) => r.text)).toEqual(['Le th\u00e9', ', cafe'])
})
