// SPDX-License-Identifier: Apache-2.0
/**
 * An insertion never takes what is selected with it and never cuts a table in two
 * (docs-insert-ui.md, Place): a picture stands in the table cell of the caret, other blocks go
 * after the block of the selection, a note mark after the selected text.
 */
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  placePicture,
  rasterPictureAttrs,
  svgPictureAttrsFor,
} from '@gladoffice/docs-core/editor/image-actions'
import { insertReferenceCaption } from '@gladoffice/docs-core/editor/insert-caption'
import {
  insertReferenceCitation,
  insertReferencesToc,
} from '@gladoffice/docs-core/editor/references'
import { setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'
import { insertHfInstrField } from '@gladoffice/docs-core/editor/hf-editor'
import { insertColumnBreak, insertPageBreak } from '@gladoffice/docs-core/editor/page-break'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { WORDART_PRESETS } from '@gladoffice/ui/wordart-presets'
import {
  insertShapeAt,
  insertTableAt,
  insertTextboxAt,
  insertWordArtAt,
} from '../src/renderer/insert-actions'
import {
  insertEquationFromLatex,
  insertInlineEquationFromLatex,
} from '../src/renderer/insert-equation'
import { submitNote, type ReviewContext } from '../src/renderer/review-actions'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const P = (words: string) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`
const cell = (words: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${P(words)}</w:tc>`
const TABLE =
  '<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
  `<w:tr>${cell('c1')}${cell('c2')}</w:tr><w:tr>${cell('c3')}${cell('c4')}</w:tr></w:tbl>`

beforeAll(() => {
  Range.prototype.getClientRects ??= () => [] as never
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})

let editor: Editor
afterEach(() => editor.destroy())

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml, withImage: true }))
  editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return parsed
}

/** the blocks of the document: `image`, `table`, `passthrough` or the words of a paragraph */
const blocks = () =>
  editor.state.doc.content.content.map((node) =>
    node.type.name === 'docTable'
      ? `table ${node.textContent}`
      : String(node.attrs.blockType ?? node.textContent),
  )

/** the selection `[from, to)` characters into the first text that reads `words` */
function select(words: string, from = 0, to = from) {
  editor.state.doc.descendants((node, pos) => {
    if (node.text === words) editor.commands.setTextSelection({ from: pos + from, to: pos + to })
  })
}
function selectBlock(index: number) {
  let pos = 0
  for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
}

async function saved(parsed: Awaited<ReturnType<typeof parseDocx>>) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const bytes = await saveDocx(parsed, plan.saveBlocks)
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  return { xml, media: Object.keys(zip.files).filter((name) => /media\/.+/.test(name)) }
}

const picture = (width: number, height: number) =>
  rasterPictureAttrs(PNG, 'Picture', { width, height })

describe('a picture inserted in a table cell', () => {
  it('stands after the caret in the cell, no wider than it, and saves there', async () => {
    const parsed = await open(P('Before') + TABLE + P('After'))
    select('c2', 2)
    placePicture(editor, (await picture(400, 200))!)
    expect(blocks()).toEqual(['Before', 'table c1c2c3c4', 'After'])
    const { xml, media } = await saved(parsed)
    // image1 is a part of the opened file that nothing in it shows, so it stays; the inserted
    // picture is there once, named by its bytes
    const parts = ['word/media/image1.png', 'word/media/image-497790947d46.png']
    expect(media).toEqual(parts)
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
    const [, second] = xml.split('c2</w:t>')
    expect(second!.slice(0, second!.indexOf('</w:tc>'))).toContain('<w:drawing>')
    // 3000 twips are 200 px, less the cell's margins
    const [, cx, cy] = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(second!)!
    expect(Number(cx) / 9525).toBeLessThan(200)
    expect(Number(cx) / 9525).toBeGreaterThan(150)
    expect(Number(cx) / Number(cy)).toBeCloseTo(2, 1)
    // the Picture tab takes it: resized before its first save, it saves at the new size
    const { from } = editor.state.selection
    const node = editor.state.doc.nodeAt(from - 1)!
    const size = { imageWidthPx: 50, imageHeightPx: 25 }
    editor.view.dispatch(setPictureAttrs(editor.state.tr, from - 1, node, size))
    const resized = await saved(parsed)
    expect(resized.xml).toContain(`<wp:extent cx="${50 * 9525}" cy="${25 * 9525}"/>`)
    expect(resized.media).toEqual(parts)
    // the caret goes on after it, in the cell
    editor.commands.setTextSelection(from)
    editor.commands.insertContent('!')
    expect(blocks()[1]).toBe('table c1c2!c3c4')
  })

  it('keeps its SVG', async () => {
    const parsed = await open(TABLE + P('After'))
    select('c1', 2)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect/></svg>'
    placePicture(editor, await svgPictureAttrsFor(svg, 'Picture', async () => PNG.split(',')[1]!))
    const { xml, media } = await saved(parsed)
    expect(xml.split('</w:tc>')[0]).toContain('svgBlip')
    expect(media.some((name) => name.endsWith('.svg'))).toBe(true)
  })

  it('goes after the table when a line of text cannot hold it (a 3D picture)', async () => {
    await open(TABLE + P('After'))
    select('c1', 1)
    placePicture(editor, { ...(await picture(40, 20)), model3d: { src: 'm.glb' } })
    expect(blocks()).toEqual(['table c1c2c3c4', 'image', 'After'])
  })
})

const label = (key: string) => key
const caption = () => insertReferenceCaption(editor, [], 'Figure', 'Text')
const heading = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>H</w:t></w:r></w:p>'

describe('an inserted block', () => {
  // the picture, the table, "After" and the heading a contents list needs; '+' is the new block
  const table = 'table c1c2c3c4'
  const places: [string, () => void, string[]][] = [
    ['a selected picture', () => selectBlock(0), ['image', '+', table, 'After', 'H']],
    ['a selected table', () => selectBlock(1), ['image', table, '+', 'After', 'H']],
    ['a caret in a cell', () => select('c1', 1), ['image', table, '+', 'After', 'H']],
    ['selected words', () => select('After', 0, 5), ['image', table, 'After', '+', 'H']],
  ]
  const inserts: [string, () => void, 'takes a line'?][] = [
    ['a caption', caption, 'takes a line'],
    ['an equation', () => insertEquationFromLatex(editor, 'x^2'), 'takes a line'],
    ['a table of contents', () => insertReferencesToc(editor, label)],
    ['a text box', () => insertTextboxAt(editor)],
    ['a shape', () => insertShapeAt(editor, 'rect')],
    ['a line', () => insertShapeAt(editor, 'line')],
    ['WordArt', () => insertWordArtAt(editor, WORDART_PRESETS[0]!)],
  ]
  const all = inserts.flatMap(([what, insert, inLine]) =>
    places
      .filter(([where]) => !inLine || where !== 'a caret in a cell')
      .map(([where, set, expected]) => ({ what, where, insert, set, expected })),
  )
  it.each(all)('$what goes after $where, which stays', async ({ what, insert, set, expected }) => {
    await open(IMAGE_PARAGRAPH_XML + TABLE + P('After') + heading)
    set()
    insert()
    const found = () =>
      blocks().map((block) => (/^(?:passthrough|Figure 1 Text)$/.test(block) ? '+' : block))
    // before a table the caret after it has a new empty paragraph
    expect(found().filter(Boolean)).toEqual(expected)
    // the next letter goes beside the new block, never over it
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    editor.commands.insertContent('!')
    expect(found().filter((block) => !block.includes('!'))).toEqual(
      // in a caption the caret goes on at its end, as in Word
      expected.filter((block, i) =>
        what === 'a caption' ? block !== '+' : expected[i - 1] !== '+' || block === table,
      ),
    )
  })

  it('goes before the paragraph the caret starts, and in the middle of one between its halves', async () => {
    await open(P('First') + P('Second'))
    select('Second')
    caption()
    expect(blocks()).toEqual(['First', 'Figure 1 Text', 'Second'])
    select('First', 2)
    caption()
    expect(blocks()).toEqual(['Fi', 'Figure 1 Text', 'rst', 'Figure 2 Text', 'Second'])
  })

  it('a caption and an equation stand in the cell of the caret and save there', async () => {
    const parsed = await open(TABLE + P('After'))
    select('c1', 2)
    insertEquationFromLatex(editor, 'x^2')
    select('c2', 2)
    caption()
    caption()
    expect(blocks()).toEqual(['table c1c2Figure 1 TextFigure 2 Textc3c4', 'After'])
    const { xml } = await saved(parsed)
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
    const [first, second] = xml.split('</w:tc>')
    expect(first).toContain('<m:oMath')
    expect(second!.match(/SEQ Figure/g)).toHaveLength(2)
    // a caption outside the table counts on
    select('After', 5)
    caption()
    expect(blocks().at(-1)).toBe('Figure 3 Text')
  })

  it('a label of two words is one identifier in a cell too, and counts on outside it', async () => {
    const parsed = await open(TABLE + P('After'))
    const twoWords = () => insertReferenceCaption(editor, [], 'Key Figure', '')
    select('c2', 2)
    twoWords()
    select('After', 5)
    twoWords()
    const { xml } = await saved(parsed)
    expect(xml.match(/SEQ [^\\]*/g)).toEqual(['SEQ "Key Figure" ', 'SEQ "Key Figure" '])
    expect(xml).toMatch(/>2<\/w:t>/)
  })

  it('a table goes after a selected picture and selected words', async () => {
    await open(IMAGE_PARAGRAPH_XML + P('After'))
    selectBlock(0)
    insertTableAt(editor, 1, 1)
    select('After', 0, 5)
    insertTableAt(editor, 1, 1)
    expect(blocks().filter(Boolean)).toEqual(['image', 'table ', 'After', 'table '])
  })

  it("the assistant's leaves the person's caret where it is", async () => {
    await open(P('First') + P('Second'))
    const chart = {
      kind: 'bar',
      title: 'T',
      categories: ['a'],
      series: [{ name: 's', values: [1] }],
    }
    const run = (name: string, input: Record<string, unknown>) =>
      executeTool(editor, { id: 't', name, input }, { bullet: null, ordered: null })
    select('First', 2)
    const box = { text: 'Box', x: 0, y: 0, width: '100pt', height: '50pt' }
    await run('insert_text_box', { ...box, afterBlockIndex: 1 })
    await run('insert_chart', { ...chart, afterBlockIndex: 1 })
    editor.commands.insertContent('!')
    expect(blocks()).toEqual(['Fi!rst', 'Second', 'chart', 'passthrough'])
  })

  it('a caption takes the empty paragraph the caret stands in, as after a new picture', async () => {
    await open(IMAGE_PARAGRAPH_XML + '<w:p/>' + P('After'))
    let empty = 0
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name === 'docParagraph' && !node.childCount) empty = pos + 1
    })
    editor.commands.setTextSelection(empty)
    caption()
    expect(blocks()).toEqual(['image', 'Figure 1 Text', 'After'])
  })
})

describe('a block beside a page break or the end of a section', () => {
  /** `^` a page break before the paragraph, `§` the end of a section, `+` the new block */
  const marked = () =>
    editor.state.doc.content.content.map(({ attrs, type, textContent }) =>
      attrs.blockType === 'passthrough' ||
      type.name === 'docTable' ||
      textContent === 'Figure 1 Text'
        ? '+'
        : (attrs.pageBreakBefore ? '^' : '') + textContent + (attrs.sectionBreak ? '§' : ''),
    )
  const sectPr = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
  const ending = `<w:p><w:pPr>${sectPr}</w:pPr><w:r><w:t>End</w:t></w:r></w:p>`
  const breakAt = (offset: number) => () => {
    select('Second', offset)
    insertPageBreak(editor)
  }
  const two = P('First') + P('Second')
  const shape = () => insertShapeAt(editor, 'rect')
  const table = () => insertTableAt(editor, 1, 1)
  const cases: [string, string, () => void, string[], string[]?][] = [
    // what a shape does where it differs: it leaves the paragraph whole
    ['a break in the text', two, breakAt(3), ['Sec', '^', '+', 'ond'], ['Sec', '^ond', '+', '']],
    ['a break at the end', two, breakAt(6), ['Second', '^', '+', '']],
    [
      'the text after a break',
      two,
      () => {
        breakAt(1)()
        select('econd', 2)
      },
      ['S', '^ec', '+', 'ond'],
      ['S', '^econd', '+', ''],
    ],
    [
      'an emptied end of a section',
      ending + P('Next'),
      () => {
        select('End', 0, 3)
        editor.commands.deleteSelection()
      },
      ['+', '§', 'Next'],
    ],
    [
      'the last words of a section',
      ending + P('Next'),
      () => select('End', 3),
      ['End', '+', '§', 'Next'],
    ],
  ]
  const all = cases.flatMap(([where, body, set, line, whole = line]) => [
    { what: 'a caption', where, body, set, insert: caption, expected: line.filter(Boolean) },
    { what: 'a table', where, body, set, insert: table, expected: line },
    { what: 'a shape', where, body, set, insert: shape, expected: whole },
  ])
  it.each(all)(
    '$what goes to the page and the section of $where',
    async ({ body, set, insert, expected }) => {
      const parsed = await open((body.includes('First') ? '' : P('First')) + body)
      set()
      insert()
      expect(marked()).toEqual(['First', ...expected])
      const { xml } = await saved(parsed)
      const count = (what: RegExp) => (xml.match(what) ?? []).length
      expect(count(/<w:pageBreakBefore\/>/g)).toBe(expected.join().includes('^') ? 1 : 0)
      const words = xml.search(/<w:tbl>|<w:drawing>|SEQ Figure/)
      if (expected.join().includes('§')) {
        expect(words).toBeGreaterThan(0)
        expect(words).toBeLessThan(xml.indexOf('w:w="11906" w:h="16838"'))
      }
      editor.commands.undo()
      expect(marked()).not.toContain('+')
    },
  )

  it('a table goes where the selection ends, in a cell or outside', async () => {
    await open(P('Before') + TABLE + P('After'))
    const at = (words: string) => {
      select(words, 1)
      return editor.state.selection.from
    }
    const [before, inCell, after] = [at('Before'), at('c1'), at('After')]
    editor.commands.setTextSelection({ from: before, to: inCell })
    insertTableAt(editor, 1, 1)
    expect(blocks()).toEqual(['Before', 'table c1c2c3c4', 'After'])
    expect(JSON.stringify(editor.getJSON())).toContain('docNestedTable')
    editor.commands.undo()
    editor.commands.setTextSelection({ from: inCell, to: after })
    insertTableAt(editor, 1, 1)
    expect(blocks()).toEqual(['Before', 'table c1c2c3c4', 'A', 'table ', 'fter'])
  })

  it('letters typed after a cross-reference are no part of it', async () => {
    await open(P('See'))
    const marks = [{ type: 'refField', attrs: { name: 'bm' } }]
    editor.commands.insertContentAt(4, { type: 'text', text: 'Figure 1', marks })
    editor.commands.setTextSelection(12)
    editor.view.dispatch(editor.state.tr.insertText('!'))
    const runs = editor.state.doc.child(0).content.content
    expect(runs.map((run) => [run.text, run.marks.length])).toEqual([
      ['See', 0],
      ['Figure 1', 1],
      ['!', 0],
    ])
  })
})

describe('what stands in a line of text', () => {
  const source = { tag: 'A1', type: 'Book', author: 'A', title: 'T', year: '2026' }
  const inserts: [string, string, () => unknown][] = [
    ['a date', '2026', () => insertHfInstrField(editor, 'DATE', '2026')],
    ['a citation', '(A, 2026)', () => insertReferenceCitation(editor, source)],
    ['a column break', 'hardBreak', () => insertColumnBreak(editor)],
    ['an inline equation', 'docInlineMath', () => insertInlineEquationFromLatex(editor, 'x')],
  ]
  it.each(inserts)(
    '%s goes after the selected words, or a selected picture',
    async (_, mark, insert) => {
      await open(P('See P312 there') + IMAGE_PARAGRAPH_XML)
      select('See P312 there', 4, 8)
      insert()
      const line = (index: number) =>
        editor.state.doc
          .child(index)
          .content.content.map((node) => node.text ?? node.type.name)
          .join('')
      expect(line(0)).toBe(`See P312${mark} there`)
      selectBlock(1)
      insert()
      expect(blocks()[1]).toBe('image')
      expect(line(2)).toBe(mark)
    },
  )

  it('a page break goes after the selected words, or a selected picture', async () => {
    await open(P('See P312 there') + IMAGE_PARAGRAPH_XML)
    select('See P312 there', 4, 8)
    insertPageBreak(editor)
    expect(blocks()).toEqual(['See P312', ' there', 'image'])
    expect(editor.state.doc.child(1).attrs.pageBreakBefore).toBe(true)
    selectBlock(2)
    insertPageBreak(editor)
    expect(blocks()).toEqual(['See P312', ' there', 'image', ''])
    expect(editor.state.doc.child(3).attrs.pageBreakBefore).toBe(true)
  })
})

describe('a new note', () => {
  const footnote = () => {
    const ctx = {
      editor,
      notePrompt: { kind: 'footnote' },
      footnotes: [],
      setFootnotes: () => undefined,
      setNotesDirty: () => undefined,
    }
    submitNote(ctx as unknown as ReviewContext, 'A note')
  }

  it('marks the end of the selected words, which stay, and typing goes on after the mark', async () => {
    await open(P('See P312 there'))
    select('See P312 there', 4, 8)
    footnote()
    const words = () => {
      const out: string[] = []
      editor.state.doc.child(0).forEach((node) => void out.push(node.text ?? node.type.name))
      return out
    }
    expect(words()).toEqual(['See P312', 'docNoteRef', ' there'])
    expect(editor.state.selection).toBeInstanceOf(TextSelection)
    editor.commands.insertContent('!')
    expect(words()).toEqual(['See P312', 'docNoteRef', '! there'])
  })

  it('stands behind the text of the last cell of a selected range, on no line of its own', async () => {
    await open(TABLE)
    const cells: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell') cells.push(pos)
    })
    const range = CellSelection.create(editor.state.doc, cells[0]!, cells[1]!)
    editor.view.dispatch(editor.state.tr.setSelection(range))
    footnote()
    const last = editor.state.doc.nodeAt(cells[1]!)!
    expect(last.childCount).toBe(1)
    expect(last.firstChild!.lastChild!.type.name).toBe('docNoteRef')
    expect(editor.state.doc.textContent).toBe('c1c2c3c4')
  })

  it('leaves a selected picture where it is', async () => {
    await open(IMAGE_PARAGRAPH_XML + P('After'))
    selectBlock(0)
    footnote()
    expect(blocks()[0]).toBe('image')
    let marks = 0
    editor.state.doc.descendants((node) => void (marks += Number(node.type.name === 'docNoteRef')))
    expect(marks).toBe(1)
  })
})
