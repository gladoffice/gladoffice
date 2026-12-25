// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, type TableModel } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { contextMenuItems } from '../src/renderer/context-menu-model'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { buildDocx, NESTED_TABLE_XML } from '../../../packages/docx-engine/tests/helpers/build-docx'

async function openNestedDoc() {
  const bytes = await buildDocx({ bodyXml: NESTED_TABLE_XML })
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed, bytes }
}

/** equivalent of the NodeView commit: mutate the docNestedTable model attribute */
function editNestedCell(editor: Editor, newText: string) {
  let done = false
  editor.state.doc.descendants((node, pos) => {
    if (done || node.type.name !== 'docNestedTable') return
    const model = node.attrs.model as TableModel
    const rows = model.rows.map((row, r) =>
      row.map((cell, c) => (r === 0 && c === 0 ? { ...cell, paras: [newText] } : cell)),
    )
    editor.view.dispatch(editor.view.state.tr.setNodeAttribute(pos, 'model', { ...model, rows }))
    done = true
  })
  expect(done).toBe(true)
}

/** the cell of a nested table as saved after `edit` of its paragraphs' texts */
async function savedNestedCell(cell: string, edit: (paras: string[]) => string[]) {
  const table = (content: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc>${content}</w:tc></w:tr></w:tbl>`
  const bytes = await buildDocx({ bodyXml: table(table(cell) + '<w:p/>') + '<w:p/>' })
  const parsed = await parseDocx(bytes)
  const doc = blocksToPmDoc(parsed.blocks)
  const nested = doc.content![0]!.content![0]!.content![0]!.content![0]!
  const model = nested.attrs!.model as TableModel
  const { richParas: _, ...read } = model.rows[0]![0]!
  nested.attrs!.model = { ...model, rows: [[{ ...read, paras: edit(read.paras) }]] }
  const zip = await JSZip.loadAsync(
    await saveDocx(parsed, pmDocToSavePlan(doc, parsed.blocks).saveBlocks),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  return xml
    .slice(xml.lastIndexOf('<w:tc>') + 6, xml.indexOf('</w:tc>'))
    .replace(/ w14:paraId="\w+"/g, '')
}
const p = (content: string) => `<w:p>${content}</w:p>`
const run = (text: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>`
const BOLD = '<w:rPr><w:b/></w:rPr>'
const [START, END] = ['<w:bookmarkStart w:id="3" w:name="bm"/>', '<w:bookmarkEnd w:id="3"/>']
const COMMENT = (content: string) =>
  `<w:commentRangeStart w:id="1"/>${content}<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>`
const CONTROL = (content: string) =>
  `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const LINK = (content: string) => `<w:hyperlink w:anchor="bm">${content}</w:hyperlink>`
const PAGE = (content: string) => `<w:fldSimple w:instr=" PAGE ">${content}</w:fldSimple>`
const typed = ([first, ...rest]: string[]) => [`${first}X`, ...rest]

describe('typing in a cell of a nested table keeps what stands beside the text', () => {
  it.each([
    ['a bookmark', p(START + run('Inner') + END)],
    ['a bookmark over two paragraphs', p(START + run('Inner')) + p(run('Second') + END)],
    ['a bookmark round the paragraph', START + p(run('Inner')) + END],
    ['a comment', p(COMMENT(run('Inner')))],
    ['a control round the paragraph', CONTROL(p(run('Inner'))) + p('')],
    ['the look of the other words', p(run('One ', BOLD) + run('Inner'))],
    ['a link', p(run('See ') + LINK(run('Inner')))],
  ])('%s', async (_name, cell) => {
    expect(await savedNestedCell(cell, typed)).toBe(cell.replace('Inner', 'InnerX'))
  })

  it('a line added or taken out leaves the marks of the others at their text', async () => {
    const cell = CONTROL(p(run('Inner'))) + p(START + run('Second') + END)
    const added = await savedNestedCell(cell, ([a, b]) => [a!, 'New', b!])
    expect(added).toMatch(/^<w:sdt>.*Inner.*<\/w:sdt><w:p>.*New.*<\/w:p><w:p>/)
    expect(added.endsWith(p(START + run('Second') + END))).toBe(true)
    expect(await savedNestedCell(cell, ([, b]) => [b!])).toBe(p(START + run('Second') + END))
  })
})

it('text deleted in a cell of a nested table is gone, with its link and field', async () => {
  const cell = p(run('Keep') + LINK(run('Link')) + PAGE(run('7')) + CONTROL(run('Held')))
  expect(await savedNestedCell(cell, () => ['Keep'])).toBe(p(run('Keep')))
  expect(await savedNestedCell(cell, () => [''])).toBe(p(''))
})

it('the comment of a paragraph taken out of a nested cell goes, one joined to another stays', async () => {
  const cell = p(run('First')) + p(COMMENT(run('Second'))) + p(run('Third'))
  expect(await savedNestedCell(cell, ([a, , c]) => [a!, c!])).toBe(
    p(run('First')) + p(run('Third')),
  )
  expect(await savedNestedCell(cell, ([a, b, c]) => [a! + b!, c!])).toContain('w:commentReference')
  expect(await savedNestedCell(cell, ([a, b, c]) => [a!, b! + c!])).toContain('w:commentReference')
  // the one with the comment is all that is left, also with a letter typed in it
  expect(await savedNestedCell(cell, ([, b]) => [b!])).toContain('w:commentReference')
  expect(await savedNestedCell(cell, ([, b]) => [`${b}x`])).toContain('w:commentReference')
  const four = p(run('Zero')) + cell
  expect(await savedNestedCell(four, ([, b, c]) => [b!, c!])).toContain('w:commentReference')
})

describe('a picture in a cell of a nested table', () => {
  const picture = (id: number) =>
    `<w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="${id}" name="P" descr="Alt${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="P"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="300000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  const table = (...cells: string[]) =>
    `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="900"/>').join('')}</w:tblGrid><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`
  async function open(...cells: string[]) {
    const bodyXml = table(table(...cells) + p('')) + p('')
    const parsed = await parseDocx(await buildDocx({ bodyXml, withImage: true }))
    const element = document.body.appendChild(document.createElement('div'))
    const content = blocksToPmDoc(parsed.blocks) as never
    const editor = new Editor({ element, extensions: editorExtensions, content })
    const tds = () => [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-nested-table td')]
    const pictures = () => editor.view.dom.querySelectorAll('.doc-nested-table .doc-inline-img')
    const commit = (td: HTMLElement) => {
      td.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
    }
    const save = async () => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
      const xml = await zip.file('word/document.xml')!.async('string')
      const media = Object.keys(zip.files).filter((file) => file.startsWith('word/media/'))
      return { xml, media, alts: [...xml.matchAll(/descr="(\w+)"/g)].map((m) => m[1]) }
    }
    return { editor, tds, pictures, commit, save }
  }

  it('a picture deleted from a cell of a nested table is gone, also after typing', async () => {
    const other = p(run('Beside') + picture(3))
    const { editor, tds, pictures, commit, save } = await open(
      p(run('Words') + picture(1)) + p(picture(2)),
      other,
    )
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect(pictures()).toHaveLength(2)
    const one = await save()
    expect(one.alts).toEqual(['Alt2', 'Alt3'])
    expect(one.xml).toContain(`<w:tc>${other}</w:tc>`)
    // the second in a later step, with a word typed beside it
    pictures()[0]!.remove()
    tds()[0]!.firstElementChild!.textContent = 'Wordsx'
    commit(tds()[0]!)
    const both = await save()
    expect(both.alts).toEqual(['Alt3'])
    expect(both.xml).toContain('Wordsx')
    editor.commands.undo()
    editor.commands.undo()
    expect(pictures()).toHaveLength(3)
    expect((await save()).alts).toEqual(['Alt1', 'Alt2', 'Alt3'])
    editor.destroy()
  })

  it('the file of the only picture goes with it, and typing alone keeps it', async () => {
    const { editor, tds, pictures, commit, save } = await open(p(run('Words') + picture(1)))
    tds()[0]!.querySelector('span')!.textContent = 'Wordsx'
    commit(tds()[0]!)
    expect(await save()).toMatchObject({ alts: ['Alt1'] })
    editor.commands.undo()
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect(await save()).toMatchObject({ alts: [], media: [] })
    editor.destroy()
  })

  it('of one picture used twice in a cell, the deleted one goes and the other keeps its place and file', async () => {
    const cell = (first: string, second: string) =>
      p(run('One') + first + run('Two') + second + run('Three'))
    for (const place of [0, 1]) {
      const { editor, tds, pictures, commit, save } = await open(cell(picture(1), picture(1)))
      pictures()[place]!.remove()
      commit(tds()[0]!)
      const { xml, media } = await save()
      expect(xml).toContain(place ? cell(picture(1), '') : cell('', picture(1)))
      expect(media).toHaveLength(1)
      editor.commands.undo()
      expect((await save()).xml).toContain(cell(picture(1), picture(1)))
      editor.destroy()
    }
  })

  it('a picture dragged to another cell of a nested table stays in the file', async () => {
    const { editor, tds, pictures, commit, save } = await open(p(picture(1)), p(run('Beside')))
    tds()[1]!.firstElementChild!.append(pictures()[0]!)
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt1'])
    editor.destroy()
  })
})

it('Delete Table of the menu of a nested table deletes that table, never the one round it', async () => {
  const { editor } = await openNestedDoc()
  const names = () => {
    const found: string[] = []
    editor.state.doc.descendants((node) => void found.push(node.type.name))
    return found
  }
  let at = -1
  editor.state.doc.descendants(
    (node, pos) => void (node.type.name === 'docNestedTable' && (at = pos)),
  )
  editor.commands.setTextSelection(4)
  const item = (nestedTable?: number) =>
    contextMenuItems(
      { editor, menu: { x: 0, y: 0, nestedTable } } as Parameters<typeof contextMenuItems>[0],
      'en',
      true,
    )
      .find(({ id }) => id === 'tableDelete')!
      .children!.find(({ id }) => id === 'deleteTable')!
  // a table inside the nested one has no place of its own in the document
  expect(item(-1).disabled).toBe(true)
  await item(at).run!()
  expect(names()).toContain('docTable')
  expect(names()).not.toContain('docNestedTable')
  await item().run!()
  expect(names()).not.toContain('docTable')
  editor.destroy()
})

describe('nested table editing end to end', () => {
  it('untouched round-trip is byte-identical', async () => {
    const { editor, parsed, bytes } = await openNestedDoc()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(bytes)
    editor.destroy()
  })

  it('nested-cell text edits use the surgical patch, outer bytes untouched', async () => {
    const { editor, parsed } = await openNestedDoc()
    editNestedCell(editor, 'EditedInnerA')
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(1)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const reparsed = await parseDocx(saved)
    const outer = reparsed.blocks[0].table!
    expect(outer.rows[0][0].paras[0]).toBe('Outer')
    expect(outer.rows[0][1].paras[0]).toBe('RightCell')
    expect(outer.rows[0][0].nestedTables![0].rows[0].map((c) => c.paras[0])).toEqual([
      'EditedInnerA',
      'InnerB',
    ])
    editor.destroy()
  })

  it('outer structural change (formatting) no longer drops nested tables on regeneration', async () => {
    const { editor, parsed } = await openNestedDoc()
    // changing the right cell's shading changes the formatting signature, taking the whole-table regeneration path
    let done = false
    editor.state.doc.descendants((node, pos) => {
      if (done || node.type.name !== 'docTableCell') return true
      if (node.textContent !== 'RightCell') return true
      editor.view.dispatch(
        editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, fill: 'FFFF00' }),
      )
      done = true
      return false
    })
    expect(done).toBe(true)
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(1)
    const reparsed = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    const outer = reparsed.blocks[0].table!
    expect(outer.rows[0][1].fill).toBe('FFFF00')
    expect(outer.rows[0][0].nestedTables![0].rows[0].map((c) => c.paras[0])).toEqual([
      'InnerA',
      'InnerB',
    ])
    editor.destroy()
  })
})

// the DOM read-back is not a faithful text encoding of the model (a trailing
// empty paragraph renders as a stripped newline): only cells the user typed in
// may be committed, or every save rewrote the untouched nested cell lossily
const NESTED_TRAILING_EMPTY_XML = NESTED_TABLE_XML.replace(
  '<w:t>InnerA</w:t></w:r></w:p>',
  '<w:t>InnerA</w:t></w:r></w:p><w:p/>',
)

function nestedModel(editor: Editor): TableModel {
  let model: TableModel | null = null
  editor.state.doc.descendants((node) => {
    if (!model && node.type.name === 'docNestedTable') model = node.attrs.model as TableModel
  })
  return model!
}

describe('nested cell pre-save commit', () => {
  it('leaves untyped cells alone even when the DOM text differs from the model', async () => {
    const bytes = await buildDocx({ bodyXml: NESTED_TRAILING_EMPTY_XML })
    const parsed = await parseDocx(bytes)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    expect(nestedModel(editor).rows[0][0].paras).toEqual(['InnerA', ''])
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    expect(nestedModel(editor).rows[0][0].paras).toEqual(['InnerA', ''])
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(bytes)
    editor.destroy()
  })

  it('a cell that holds tracked changes takes no typing and a click says why, so no struck word comes back as text', async () => {
    const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
    const bodyXml = NESTED_TABLE_XML.replace(
      '<w:r><w:t>InnerA</w:t></w:r>',
      `<w:r><w:t>Kept</w:t></w:r><w:ins ${by}><w:r><w:t>new</w:t></w:r></w:ins><w:del ${by}><w:r><w:delText>old</w:delText></w:r></w:del>`,
    )
    const parsed = await parseDocx(await buildDocx({ bodyXml }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    for (const td of editor.view.dom.querySelectorAll('.doc-nested-table td')) {
      if (td.getAttribute('contenteditable') !== 'true') continue
      td.textContent += '!'
      td.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const said: string[] = []
    setToastEmitter((toast) => said.push(toast.text))
    const [locked, open] = editor.view.dom.querySelectorAll('.doc-nested-table td')
    for (const [td, detail] of [
      [open!, 1],
      [locked!, 1],
      [locked!, 2],
    ] as const)
      td.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    setToastEmitter(null)
    expect(said).toEqual([t('ribbonCellLocked')])
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:delText>old</w:delText>')
    expect(xml).toMatch(/<w:ins [^>]*><w:r><w:t>new</)
    expect(xml).toContain('InnerB!')
    editor.destroy()
  })

  it('commits the cell the user typed in', async () => {
    const { editor } = await openNestedDoc()
    const td = editor.view.dom.querySelector('.doc-nested-table td') as HTMLElement
    td.textContent = 'Typed'
    td.dispatchEvent(new Event('input', { bubbles: true }))
    window.dispatchEvent(new Event('ai-docs-commit-tables'))
    expect(nestedModel(editor).rows[0].map((c) => c.paras[0])).toEqual(['Typed', 'InnerB'])
    editor.destroy()
  })
})
