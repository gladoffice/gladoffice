// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, type TableModel } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { loadNestedReview, nestedReview } from '@gladoffice/docs-core/editor/nested-review'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { noteRefsOf } from '@gladoffice/docs-core/editor/extensions/note-numbers'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { noteDocumentSwapped } from '../src/renderer/file-load'
import { contextMenuItems } from '../src/renderer/context-menu-model'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import {
  buildDocx,
  NESTED_TABLE_XML,
  TINY_PNG_BASE64,
} from '../../../packages/docx-engine/tests/helpers/build-docx'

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

it('a cleared cell keeps the control round its first line, also with an empty line after it', async () => {
  const cell = CONTROL(p(run('Inner'))) + p('')
  expect(await savedNestedCell(cell, () => [''])).toBe(CONTROL(p('')))
})

const NOTE = '<w:r><w:footnoteReference w:id="1"/></w:r>'
const SYM = (code: string, font = 'Wingdings') =>
  `<w:r><w:sym w:font="${font}" w:char="${code}"/></w:r>`

describe('symbols, note marks and equations in a cell of a nested table', () => {
  const table = (content: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr>${content}</w:tr></w:tbl>`
  const open = async (...cells: string[]) => {
    const inside = cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')
    const bodyXml = table(`<w:tc>${table(inside)}${p('')}</w:tc>`) + p('')
    const parsed = await parseDocx(await buildDocx({ bodyXml }))
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const tds = () => [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-nested-table td')]
    const commit = (td: HTMLElement) => {
      td.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
    }
    /** the first cell as saved */
    const save = async () => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
      const xml = await zip.file('word/document.xml')!.async('string')
      return xml
        .slice(xml.lastIndexOf('<w:tbl>'))
        .replace(/ w14:paraId="\w+"/g, '')
        .replace(/^.*?<w:tc>|<\/w:tc>.*$/gs, '')
    }
    return { editor, tds, commit, save }
  }

  it('a retyped nested line keeps its own comment and control through Undo', async () => {
    const held = (text: string) => CONTROL(p(COMMENT(run(text))))
    const tail = p(run('Last'))
    const original = p(run('Same')) + held('Mine') + p(run('Same')) + tail
    const file = await open(original)
    const td = file.tds()[0]!
    const [first, mine, third] = [...td.children]
    mine!.textContent = 'Same'
    first!.remove()
    third!.remove()
    file.commit(td)
    expect(await file.save()).toBe(held('Same') + tail)
    const again = file.tds()[0]!
    again.children[0]!.append('!')
    file.commit(again)
    expect(await file.save()).toBe(held('Same!') + tail)
    file.editor.commands.undo()
    expect(await file.save()).toBe(held('Same') + tail)
    file.editor.commands.undo()
    expect(await file.save()).toBe(original)
    file.editor.destroy()
  })

  it('a line joined into an emptied block keeps its comment in its own control', async () => {
    const held = CONTROL(p(COMMENT(run('Mine'))))
    const file = await open(p(run('Other')) + held + p(run('Last')))
    const td = file.tds()[0]!
    const [first, mine, last] = [...td.children]
    first!.replaceChildren(...mine!.childNodes)
    mine!.remove()
    last!.append('!')
    file.commit(td)
    expect(await file.save()).toBe(held + p(run('Last!')))
    file.editor.destroy()
  })

  it('typing in a line with a symbol keeps it, also one with no plain character', async () => {
    for (const sym of [SYM('F0A8'), SYM('F0FE'), SYM('F041', 'Unknown Symbols')]) {
      const file = await open(p(sym + run(' Yes')) + p(run('No')))
      const [td] = file.tds()
      expect(td!.getAttribute('contenteditable')).toBe('true')
      td!.children[0]!.append('!')
      file.commit(td!)
      expect(await file.save()).toBe(p(sym + run(' Yes!')) + p(run('No')))
      const again = file.tds()[0]!
      again.children[0]!.append('?')
      again.append(Object.assign(document.createElement('div'), { textContent: 'New' }))
      file.commit(again)
      const saved = await file.save()
      expect(saved).toContain(p(sym + run(' Yes!?')) + p(run('No')))
      expect(saved).toContain('New')
      file.editor.destroy()
    }
  })

  it('a line with a letter in a symbol font keeps it, and what is typed is in no symbol font', async () => {
    const fonts = (font: string) => `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>`
    const look = (font: string) => `<w:rPr><w:b/>${fonts(font)}</w:rPr>`
    for (const [char, font] of [
      ['ü', 'Wingdings'],
      ['\uf0fc', 'Wingdings'],
      ['C', 'Wingdings'],
      ['a', 'Symbol'],
      ['n', 'Webdings'],
    ] as const) {
      const sym = run(char, look(font))
      const file = await open(p(sym + run(' Yes')) + p(sym))
      const td = file.tds()[0]!
      for (const line of [...td.children]) line.append('!')
      td.append(Object.assign(document.createElement('div'), { textContent: 'New' }))
      file.commit(td)
      const saved = await file.save()
      expect(saved.startsWith(p(sym + run(' Yes!')) + p(sym + run('!', BOLD)))).toBe(true)
      expect(saved.split(fonts(font))).toHaveLength(3)
      expect(saved).toContain('New')
      file.editor.destroy()
    }
  })

  it('a deleted symbol is gone', async () => {
    const file = await open(p(SYM('F0A8') + run('Yes')))
    file.tds()[0]!.children[0]!.textContent = 'Yes'
    file.commit(file.tds()[0]!)
    expect(await file.save()).toBe(p(run('Yes')))
    file.editor.destroy()
  })

  it.each([
    ['note mark', NOTE],
    ['equation', '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>'],
    [
      'phonetic guide',
      `<w:r><w:ruby><w:rubyPr/><w:rt>${run('kan')}</w:rt><w:rubyBase>${run('字')}</w:rubyBase></w:ruby></w:r>`,
    ],
  ])('a cell with a %s takes no typing in any line, and a click says so', async (_, mark) => {
    const held = p(run('Held') + mark)
    // also with a second line of the same text, and a plain one
    const cell = p(run('One')) + held + p(run('Two')) + held + p(SYM('F0A8'))
    const file = await open(cell, p(run('Beside')))
    const said: string[] = []
    setToastEmitter((toast) => said.push(toast.text))
    const [td, beside] = file.tds()
    expect(td!.getAttribute('contenteditable')).toBe('false')
    expect(td!.querySelector('[contenteditable="true"]')).toBeNull()
    for (const line of [td!.children[0]!, td!.children[1]!, beside!])
      line.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    setToastEmitter(null)
    expect(said).toEqual(Array(2).fill(t('ribbonCellMarks')))
    beside!.children[0]!.append('!')
    file.commit(beside!)
    expect(await file.save()).toBe(cell)
    expect(file.tds()[0]!.getAttribute('contenteditable')).toBe('false')
    file.editor.destroy()
  })

  it('typing beside a cell with a note mark keeps its note in the list of the page', async () => {
    const file = await open(p(run('One')) + p(run('Held') + NOTE), p(run('Beside')))
    const notes = () => {
      const refs: unknown[] = []
      file.editor.state.doc.descendants(({ type, attrs }) => {
        if (type.name === 'docNestedTable') refs.push(...noteRefsOf({ table: attrs.model }))
      })
      return refs
    }
    const before = notes()
    expect(before).toMatchObject([{ kind: 'footnote', id: '1' }])
    file.tds()[1]!.children[0]!.append('!')
    file.commit(file.tds()[1]!)
    expect(file.tds()[1]!.textContent).toBe('Beside!')
    expect(notes()).toEqual(before)
    file.editor.destroy()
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
  const picture = (id: number, file = id) =>
    `<w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="${id}" name="P" descr="Alt${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="P"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5${file}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="300000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  const table = (...cells: string[]) =>
    `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="900"/>').join('')}</w:tblGrid><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`
  const files = [1, 2, 3, 4, 5, 6]
  const extraRels = files
    .map(
      (i) =>
        `<Relationship Id="rId5${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p${i}.png"/>`,
    )
    .join('')
  const binaryParts = files.map((i) => ({
    path: `word/media/p${i}.png`,
    base64: btoa(atob(TINY_PNG_BASE64) + i),
    extension: 'png',
    contentType: 'image/png',
  }))
  const open = (...cells: string[]) => openTables(cells)
  async function openTables(...tables: string[][]) {
    const bodyXml = table(tables.map((cells) => table(...cells) + p('')).join('')) + p('')
    const parsed = await parseDocx(await buildDocx({ bodyXml, extraRels, binaryParts }))
    const element = document.body.appendChild(document.createElement('div'))
    const content = blocksToPmDoc(parsed.blocks) as never
    const editor = new Editor({ element, extensions: editorExtensions, content })
    const tds = () => [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-nested-table td')]
    const pictures = () => editor.view.dom.querySelectorAll('.doc-nested-table .doc-inline-img')
    const commit = (...changed: HTMLElement[]) => {
      for (const td of changed) td.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
    }
    const save = async () => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const bytes = await saveDocx(parsed, plan.saveBlocks)
      const zip = await JSZip.loadAsync(bytes)
      const xml = await zip.file('word/document.xml')!.async('string')
      const media = Object.keys(zip.files).filter((file) => file.startsWith('word/media/'))
      return { bytes, xml, media, alts: [...xml.matchAll(/descr="(\w+)"/g)].map((m) => m[1]) }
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

  it('a picture deleted from a nested cell is gone from a row that is written again, the rest as read', async () => {
    const other = p(run('Beside') + picture(3))
    const { editor, tds, pictures, commit, save } = await open(
      p(run('Words') + picture(1) + picture(2)),
      other,
    )
    pictures()[0]!.remove()
    commit(tds()[0]!)
    let outer = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docParagraph' && outer < 0) outer = pos
    })
    editor.view.dispatch(editor.state.tr.insertText('Typed', outer + 1))
    const { xml, alts } = await save()
    expect(xml).toContain('Typed')
    expect(alts).toEqual(['Alt2', 'Alt3'])
    expect(xml).toContain(`<w:tc>${other}</w:tc>`)
    editor.destroy()
  })

  it('the file of the only picture goes with it, and typing alone keeps it', async () => {
    const { editor, tds, pictures, commit, save } = await open(p(run('Words') + picture(1)))
    tds()[0]!.querySelector('span')!.textContent = 'Wordsx'
    commit(tds()[0]!)
    expect(await save()).toMatchObject({ alts: ['Alt1'] })
    // the page shows what the file keeps, and one deleted later goes
    expect(tds()[0]!.textContent).toBe('Wordsx')
    expect(pictures()).toHaveLength(1)
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect(await save()).toMatchObject({ alts: [] })
    editor.commands.undo()
    editor.commands.undo()
    pictures()[0]!.remove()
    commit(tds()[0]!)
    const { alts, media } = await save()
    expect(alts).toEqual([])
    expect(media).not.toContain('word/media/p1.png')
    editor.destroy()
  })

  it('a copied nested table typed in is saved with the pictures its page shows', async () => {
    const drawing = (uri: string, graphic: string) =>
      `<w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="9" name="D"/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    const chart = drawing(
      'http://schemas.openxmlformats.org/drawingml/2006/chart',
      '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId30"/>',
    )
    const wps = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
    const box = drawing(
      wps,
      `<wps:wsp xmlns:wps="${wps}"><wps:cNvSpPr txBox="1"/><wps:spPr/><wps:txbx><w:txbxContent>${p(run('Boxed'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`,
    )
    for (const beside of ['', chart, box]) {
      const { editor, tds, pictures, commit, save } = await open(
        p(run('Words', BOLD) + beside + picture(1)) + p(run('Second') + picture(2)),
      )
      let at = -1
      editor.state.doc.descendants(
        (node, pos) => void (node.type.name === 'docNestedTable' && (at = pos)),
      )
      editor.view.dispatch(editor.state.tr.insert(at + 1, editor.state.doc.nodeAt(at)!))
      const copy = tds()[1]!
      copy.querySelector('span')!.textContent = 'Wordsx'
      commit(copy)
      expect(pictures()).toHaveLength(4)
      const { xml, alts, bytes } = await save()
      expect(alts).toEqual(['Alt1', 'Alt2', 'Alt1', 'Alt2'])
      expect(xml).toMatch(
        /Wordsx<(?:(?!<\/w:p>).)*descr="Alt1".*Second<(?:(?!<\/w:p>).)*descr="Alt2"/,
      )
      const again = JSON.stringify(blocksToPmDoc((await parseDocx(bytes)).blocks))
      expect(again).toContain('Wordsx')
      expect(new Set(again.match(/Alt\d/g))).toEqual(new Set(['Alt1', 'Alt2']))
      editor.destroy()
    }
  })

  it('a picture deleted from a cell goes though the page shows the same one elsewhere', async () => {
    const cell = p(run('One') + picture(1) + run('Two') + picture(2, 1))
    const { editor, tds, pictures, commit, save } = await openTables([cell], [p(picture(3, 1))])
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt2', 'Alt3'])
    // the browser puts a copy in place of a picture when it joins lines
    pictures()[0]!.replaceWith(pictures()[0]!.cloneNode())
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt2', 'Alt3'])
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt3'])
    editor.commands.undo()
    editor.commands.undo()
    expect((await save()).xml).toContain(cell)
    editor.destroy()
  })

  it('a picture deleted after a cancelled, undone or finished drag goes', async () => {
    const drag = (img: Element) => img.dispatchEvent(new Event('dragstart', { bubbles: true }))
    const cells = [[p(picture(1))], [p(run('Beside'))]]
    for (const kind of ['cancelled', 'undone', 'finished']) {
      const { editor, tds, pictures, commit, save } = await openTables(...cells)
      const [from, to] = tds()
      const img = pictures()[0]!
      const home = img.parentElement!
      drag(img)
      if (kind === 'cancelled') img.dispatchEvent(new Event('dragend', { bubbles: true }))
      else {
        img.remove()
        commit(from!)
        to!.firstElementChild!.append(img.cloneNode())
        commit(from!, to!)
        expect(await save(), kind).toMatchObject({ alts: ['Alt1'] })
        // the element the drag began on is out of the page, and so is its end
        document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
        commit(from!, to!)
        expect(await save(), kind).toMatchObject({ alts: ['Alt1'] })
        if (kind === 'undone') {
          pictures()[0]!.remove()
          home.append(img)
          commit(from!, to!)
          expect(await save(), kind).toMatchObject({ alts: ['Alt1'] })
        }
      }
      const shown = pictures()[0]!
      const td = shown.closest('td')!
      shown.remove()
      commit(td)
      expect(await save(), kind).toMatchObject({ alts: [] })
      editor.destroy()
    }
  })

  it('a picture dragged on, or to a cell that is typed in then, stays in the file', async () => {
    const press = () => document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
    const words = (word: string) => [p(run(word))]
    const moved = [p(run('One') + picture(1))]
    // the table it goes to may be saved before or after its own
    for (const cells of [
      [moved, words('Two'), words('Six')],
      [words('Two'), moved, words('Six')],
    ])
      for (const isEnded of [false, true]) {
        const { editor, tds, pictures, commit, save } = await openTables(...cells)
        const td = (word: string) => tds().find((cell) => cell.textContent!.startsWith(word))!
        for (const word of ['Two', 'Six']) {
          const img = pictures()[0]!
          img.dispatchEvent(new Event('dragstart', { bubbles: true }))
          img.remove()
          td(word).firstElementChild!.append(img.cloneNode())
          if (isEnded) press()
          commit(...tds())
          expect(pictures()).toHaveLength(1)
          expect(await save()).toMatchObject({ alts: ['Alt1'] })
        }
        td('Six').querySelector('span')!.textContent = 'Sixty'
        for (let i = 0; i < 2; i++) {
          commit(td('Six'))
          press()
          expect(await save()).toMatchObject({ alts: ['Alt1'] })
        }
        editor.destroy()
      }
  })

  it('a picture dragged beside another of the same image stays when that one is deleted', async () => {
    const large = picture(1).replaceAll('300000', '900000')
    for (const cells of [
      [[p(large)], [p(run('Two') + picture(2, 1))]],
      [[p(run('Two') + picture(2, 1))], [p(large)]],
    ])
      for (const isTyped of [false, true]) {
        const { editor, tds, pictures, commit, save } = await openTables(...cells)
        const to = tds().find((td) => td.textContent === 'Two')!
        const img = [...pictures()].find((one) => !to.contains(one))!
        const small = to.querySelector('.doc-inline-img')!
        img.dispatchEvent(new Event('dragstart', { bubbles: true }))
        img.remove()
        to.firstElementChild!.append(img.cloneNode())
        document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
        small.remove()
        if (isTyped) to.querySelector('span')!.textContent = 'Twos'
        for (let i = 0; i < 2; i++) {
          commit(...tds())
          expect((await save()).alts).toContain('Alt1')
        }
        editor.destroy()
      }
  })

  it('a picture dragged into another field of the page stays in the file', async () => {
    const { editor, tds, pictures, commit, save } = await open(p(picture(1)))
    const field = document.body.appendChild(document.createElement('div'))
    field.setAttribute('contenteditable', 'true')
    const img = pictures()[0]!
    img.dispatchEvent(new Event('dragstart', { bubbles: true }))
    img.remove()
    field.append(img.cloneNode())
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt1'])
    // its field drawn anew without it
    field.replaceChildren()
    commit(tds()[0]!)
    expect((await save()).alts).toEqual(['Alt1'])
    field.remove()
    editor.destroy()
  })

  it('two pictures dragged with the text round them stay in the file', async () => {
    const { editor, tds, pictures, commit, save } = await openTables(
      [p(run('Words') + picture(1) + picture(2))],
      [p(run('Beside'))],
    )
    const [from, to] = tds()
    const line = from!.firstElementChild!
    line.firstElementChild!.dispatchEvent(new Event('dragstart', { bubbles: true }))
    const copy = line.cloneNode(true) as Element
    line.replaceChildren()
    commit(from!)
    to!.append(copy)
    commit(to!)
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
    commit(tds()[0]!)
    const { alts, xml } = await save()
    expect(alts).toEqual(['Alt1', 'Alt2'])
    expect(xml).toContain('Words')
    expect(pictures().length).toBeGreaterThanOrEqual(2)
    editor.destroy()
  })

  it('a deleted picture goes though the thumbnail of its page still shows it', async () => {
    const { editor, tds, pictures, commit, save } = await open(p(picture(1)))
    const thumbnail = document.body.appendChild(document.createElement('button'))
    thumbnail.className = 'nav-thumb'
    thumbnail.append(pictures()[0]!.cloneNode())
    pictures()[0]!.remove()
    commit(tds()[0]!)
    expect(await save()).toMatchObject({ alts: [] })
    thumbnail.remove()
    editor.destroy()
  })

  it('a picture dragged to a cell of this or another nested table stays in the file', async () => {
    for (const cells of [
      [[p(picture(1)), p(run('Beside'))]],
      [[p(picture(1))], [p(run('Beside'))]],
    ])
      for (const isLate of [false, true]) {
        const { editor, tds, pictures, commit, save } = await openTables(...cells)
        const [from, to] = tds()
        const img = pictures()[0]!
        img.dispatchEvent(new Event('dragstart', { bubbles: true }))
        img.remove()
        // the focus may leave the cell before the picture is in the other one
        if (isLate) commit(from!)
        to!.firstElementChild!.append(img.cloneNode())
        commit(from!, to!)
        expect(pictures()).toHaveLength(1)
        expect(await save()).toMatchObject({ alts: ['Alt1'] })
        editor.destroy()
      }
  })

  it('a picture deleted with Track Changes on is struck, and Reject brings it back', async () => {
    // ends a drag an earlier test began, during which nothing counts as deleted
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
    await loadNestedReview()
    const { editor, tds, pictures, commit, save } = await open(p(run('Words') + picture(1)))
    Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Ann' })
    pictures()[0]!.remove()
    tds()[0]!.firstElementChild!.firstElementChild!.textContent = 'Words!'
    commit(tds()[0]!)
    expect(editor.view.dom.querySelector('.doc-del .doc-inline-img')).not.toBeNull()
    const struck = await save()
    expect(struck.xml).toMatch(/<w:del [^>]*"Ann"[^>]*><w:r>.*descr="Alt1".*<\/w:del>/)
    expect(struck.xml).toMatch(/<w:ins [^>]*"Ann"[^>]*><w:r><w:t[^>]*>!</)
    rejectAllRevisions(editor)
    const back = await save()
    expect(back.alts).toEqual(['Alt1'])
    expect(back.xml).not.toMatch(/<w:(ins|del)\b/)
    editor.commands.undo()
    acceptAllRevisions(editor)
    const gone = await save()
    expect(gone.alts).toEqual([])
    expect(gone.xml).toContain('Words')
    editor.destroy()
    delete nestedReview.changes
  })

  it('whatever is deleted, moved and undone in nested cells, what the page shows is saved', async () => {
    for (let seed = 1; seed <= 150; seed++) {
      let state = seed * 2654435761
      const pick = (n: number) => ((state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 8) % n
      const line = (i: number) =>
        p(
          (i % 2
            ? COMMENT(run(`Word${i}`)).replaceAll('w:id="1"', `w:id="${i}"`)
            : run(`Word${i}`)) + (i % 3 ? picture(1 + (i % 6)) : ''),
        )
      const { editor, tds, pictures, commit, save } = await openTables(
        [line(1) + line(2) + line(3), line(4) + line(5)],
        [line(6) + line(7) + line(8)],
      )
      const home = (i: number) => tds()[i < 4 ? 0 : i < 6 ? 1 : 2]!
      for (let step = 0; step < 6; step++) {
        const cells = tds()
        const [from, to] = [cells[pick(3)]!, cells[pick(3)]!]
        const lines = [...from.children]
        const imgs = [...from.querySelectorAll('.doc-inline-img')]
        const act = pick(5)
        if (act === 4) editor.commands.undo()
        else if (act < 2 && lines.length > 1) {
          const moved = lines[pick(lines.length)]!
          if (act) moved.dispatchEvent(new Event('dragstart', { bubbles: true }))
          if (act) to.insertBefore(moved, to.children[pick(to.children.length + 1)] ?? null)
          else moved.remove()
        } else if (imgs.length) {
          const img = imgs[pick(imgs.length)]!
          if (act === 3) {
            img.dispatchEvent(new Event('dragstart', { bubbles: true }))
            to.lastElementChild!.append(img)
          } else img.remove()
        }
        if (pick(2)) document.body.dispatchEvent(new Event('keydown', { bubbles: true }))
        if (act !== 4) commit(...(pick(2) ? [from, to] : [to, from]))
        const { xml, media } = await save()
        const name = `seed ${seed}, step ${step}`
        for (const td of tds())
          for (const word of td.textContent!.match(/Word\d/g) ?? []) {
            expect(xml.replace(/<[^>]+>/g, ''), name).toContain(word)
            const i = Number(word.at(-1))
            if (i % 2 && td === home(i))
              expect(xml, name).toContain(`<w:commentReference w:id="${i}"/>`)
          }
        const shown = new Set([...pictures()].map((img) => img.getAttribute('src')))
        expect(media.length, name).toBeGreaterThanOrEqual(shown.size)
        for (const src of shown) {
          const file = files.find((i) => src!.endsWith(btoa(atob(TINY_PNG_BASE64) + i)))
          expect(xml, name).toContain(`r:embed="rId5${file}"`)
        }
      }
      editor.destroy()
    }
  }, 120_000)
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
  const items = (nestedTable?: number) =>
    contextMenuItems(
      { editor, menu: { x: 0, y: 0, nestedTable } } as Parameters<typeof contextMenuItems>[0],
      'en',
      true,
    )
  const parts = (menu: string, nestedTable?: number) =>
    items(nestedTable).find(({ id }) => id === menu)!.children!
  const item = (nestedTable?: number) =>
    parts('tableDelete', nestedTable).find(({ id }) => id === 'deleteTable')!
  // the commands know the table round it alone
  const others = (nestedTable?: number) =>
    ['tableDelete', 'tableInsert', 'tableDistribute', 'tableAlign', 'tableTextDir', 'tableAutoFit']
      .flatMap((menu) => parts(menu, nestedTable))
      .concat(items(nestedTable).filter(({ id }) => /^(?:mergeCells|split)/.test(id)))
      .filter(({ id }) => id !== 'deleteTable')
  expect(others(at).every(({ disabled }) => disabled)).toBe(true)
  // a caret in the only row of one cell: nothing to merge, no table to split off
  const off = others().filter(({ disabled }) => disabled)
  expect(off.map(({ id }) => id)).toEqual(['mergeCells', 'splitTable'])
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

  it('a row rebuilt for text beside a nested table keeps its tracked rows and every other byte of it', async () => {
    const row = /<w:tr>(?:(?!<w:tr>).)*InnerB.*?<\/w:tr>/.exec(NESTED_TABLE_XML)![0]
    const rows = ['ins', 'del'].map((kind, id) =>
      row.replace('<w:tr>', `<w:tr><w:trPr><w:${kind} w:id="${id + 8}" w:author="Bob"/></w:trPr>`),
    )
    const nested = /<w:tbl>(?:(?!<w:tbl>).)*InnerB.*?<\/w:tbl>/
    const bodyXml = NESTED_TABLE_XML.replace(row, row + rows.join(''))
    const parsed = await parseDocx(await buildDocx({ bodyXml }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const save = async () => {
      const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const zip = await JSZip.loadAsync(await saveDocx(parsed, saveBlocks))
      const xml = await zip.file('word/document.xml')!.async('string')
      return nested.exec(xml.replace(/ w14:paraId="\w+"/g, ''))![0]
    }
    const was = nested.exec(bodyXml)![0]
    editor.commands.insertContentAt(3, 'Typed ')
    expect(await save()).toBe(was)
    editNestedCell(editor, 'Edited')
    expect(await save()).toBe(was.replace('<w:t>InnerA', '<w:t xml:space="preserve">Edited'))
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
    delete nestedReview.changes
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

  it('Track Changes warns once per document while the recorder of nested cells has not loaded', async () => {
    delete nestedReview.changes
    const said: string[] = []
    setToastEmitter(({ text }) => said.push(text))
    const { editor } = await openNestedDoc()
    const type = (word: string) => {
      const td = editor.view.dom.querySelector('.doc-nested-table td')!
      td.textContent = word
      td.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
      expect(nestedModel(editor).rows[0][0].paras).toEqual([word])
    }
    try {
      type('Off')
      expect(said).toEqual([])
      editor.storage.trackChanges.enabled = true
      type('First')
      type('Second')
      const warning = t('ribbonNestedUntracked')
      expect(said).toEqual([warning])
      noteDocumentSwapped(editor)
      type('Third')
      expect(said).toEqual([warning, warning])
    } finally {
      editor.destroy()
      setToastEmitter(null)
    }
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
