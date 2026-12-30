// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All in every place a Word file keeps tracked changes
// (docs-word-fidelity.md, 10).
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
import { countTrackedChangesXml, settleOutside } from '@gladoffice/docx-engine'
import { addRowAfter } from '@tiptap/pm/tables'
import { deleteRow } from '@gladoffice/docs-core/editor/table-ops'
import type { Node } from '@tiptap/pm/model'
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { withoutPictures } from '@gladoffice/docs-core/editor/convert/pm-table-model'
import { pasteReader } from '@gladoffice/docs-core/editor/paste-source'
import { placeless } from '@gladoffice/docs-core/editor/drag-copy'
import { describe, expect, it, vi } from 'vitest'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { PLACES, PLAIN } from '../../../packages/docx-engine/tests/helpers/tracked-places'
import { fixture } from './helpers/agent-controller-fixture'
import { notesPart } from './helpers/notes'

const BY = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
const ALL = { accept: 'All changes accepted', reject: 'All changes rejected' }

/** the parts of the file as text */
async function partsOf(bytes: Uint8Array): Promise<Record<string, string>> {
  const files = Object.values((await JSZip.loadAsync(bytes)).files).filter((file) => !file.dir)
  return Object.fromEntries(
    await Promise.all(files.map(async (file) => [file.name, await file.async('string')])),
  )
}
const pending = (parts: Record<string, string>) =>
  Object.keys(parts).filter((name) => countTrackedChangesXml(parts[name]!))
const words = (parts: Record<string, string>) =>
  ['new', 'old'].filter((word) => Object.values(parts).some((xml) => xml.includes(`${word}</w:t>`)))

async function open(name: string, change = (options: (typeof PLACES)[string]) => options) {
  const bytes = new Uint8Array(await buildDocx(change(PLACES[name]!)))
  const file = await fixture(bytes)
  const parts = async () => partsOf((await file.serialize()).bytes)
  const all = async (action: 'accept' | 'reject', says: string = ALL[action]) => {
    file.controller.setStatus('')
    const { onAcceptRevision, onRejectRevision } = file.controller.ribbonActions
    ;(action === 'accept' ? onAcceptRevision : onRejectRevision)(true, placesLeft)
    await vi.waitFor(() => expect(file.controller.status).toContain(says), 15_000)
    flushSync()
  }
  return { ...file, bytes, parts, all }
}

for (const action of ['accept', 'reject'] as const)
  for (const name of Object.keys(PLACES)) {
    it(`${action} all settles it, and one Undo and Redo take it back and forth: ${name}`, async () => {
      const { controller, bytes, parts, all } = await open(name)
      const before = await partsOf(bytes)
      const listed = controller.revisionsElsewhere
      const [part] = pending(before)
      const place = part!.replace(/word\/|\d*\.xml/g, '').replace('document', 'body')
      // the editor lists a content control's own
      if (name === 'content control') {
        expect(listed).toEqual([])
        expect(controller.revisionCount).toBeGreaterThan(0)
      } else expect(listed).toEqual([[place, countTrackedChangesXml(before[part!]!)]])
      await all(action)
      expect(controller.revisionsElsewhere).toEqual([])
      const after = await parts()
      expect(pending(after)).toEqual([])
      const held = pending(before)
      expect(Object.keys(before).filter((part) => before[part] !== after[part])).toEqual(held)
      if (before[held[0]!]!.includes('delText'))
        expect(words(after)).toEqual([action === 'accept' ? 'new' : 'old'])

      expect(controller.editor.commands.undo()).toBe(true)
      flushSync()
      expect(await parts()).toEqual(before)
      expect(controller.revisionsElsewhere).toEqual(listed)
      expect(controller.editor.can().undo()).toBe(false)
      expect(controller.editor.commands.redo()).toBe(true)
      flushSync()
      expect(await parts()).toEqual(after)
    })

    it(`the assistant's ${action}_changes settles it in one Undo: ${name}`, async () => {
      const { bytes, parts, call, undo } = await open(name)
      const before = await partsOf(bytes)
      const { output } = await call(`${action}_changes`, { all: true })
      expect(output).not.toContain('also stay')
      expect(pending(await parts())).toEqual([])
      await undo()
      flushSync()
      expect(await parts()).toEqual(before)
    })
  }

it.each([
  ['accept', 'del', 'new'],
  ['reject', 'ins', 'old'],
] as const)(
  '%s all takes a nested table away whose rows all go, and nothing beside it, edited or not',
  async (action, kind, word) => {
    const by = 'w:id="7" w:author="Bob"'
    const text = (tag: string, words: string) => `<w:r><w:${tag}>${words}</w:${tag}></w:r>`
    const table = (cells: string, row = '') =>
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid><w:tr>${row}${cells}</w:tr></w:tbl>`
    const goes = table(
      `<w:tc><w:p>${text('t', 'Gone')}</w:p></w:tc>`,
      `<w:trPr><w:${kind} ${by}/></w:trPr>`,
    )
    const both = `<w:ins ${by}>${text('t', 'new')}</w:ins><w:del ${by}>${text('delText', 'old')}</w:del>`
    const stays = table(`<w:tc><w:p>${text('t', 'Kept')}${both}</w:p></w:tc>`)
    const red = '<w:tcPr><w:shd w:val="clear" w:fill="FF0000"/></w:tcPr>'
    const right = PLAIN.replace('<w:p>', '<w:p><w:pPr><w:jc w:val="right"/></w:pPr>')
    const bodyXml =
      table(`<w:tc>${PLAIN}${goes}${PLAIN}${stays}<w:p/></w:tc><w:tc>${red}${right}</w:tc>`) +
      `<w:p>${text('t', 'Last')}${both}</w:p>`
    for (const edit of [false, true]) {
      const { controller, bytes, parts, all, serialize } = await open('nested table', () => ({
        bodyXml,
      }))
      const { editor } = controller
      if (edit) editor.commands.insertContentAt(editor.state.doc.content.size - 1, '!')
      const before = await parts()
      await all(action)
      const after = await parts()
      expect(pending(after)).toEqual([])
      expect(words(after)).toEqual([word])
      const xml = after['word/document.xml']!
      expect(xml).not.toContain('Gone')
      expect(xml.match(/FF0000|w:val="right"|Kept/g)).toHaveLength(3)
      // a change the editor lists, behind the table that went
      expect(editor.state.doc.lastChild!.textContent).toBe(`Last${word}${edit ? '!' : ''}`)
      // the editor shows what the file holds
      const again = await fixture(new Uint8Array((await serialize()).bytes))
      expect(editor.getJSON()).toEqual(again.controller.editor.getJSON())
      expect(editor.commands.undo()).toBe(true)
      flushSync()
      expect(await parts()).toEqual(before)
      if (!edit) expect(before).toEqual(await partsOf(bytes))
    }
  },
)

it.each([
  ['accept', 'new'],
  ['reject', 'old'],
] as const)(
  `%s all settles the nested table of a table that was edited, itself too`,
  async (action, word) => {
    const { controller, parts, all } = await open('nested table', ({ bodyXml }) => {
      const [head, tail] = bodyXml.split('</w:tc></w:tr></w:tbl><w:p/>')
      const other = `</w:tc><w:tc>${PLAIN}</w:tc></w:tr></w:tbl>${PLAIN}`
      return { bodyXml: head + other + tail }
    })
    const { state, view } = controller.editor
    const tr = state.tr
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'docNestedTable') return
      // as its node view commits a cell typed in
      const model = structuredClone(node.attrs.model)
      Object.assign(model.rows[0][1], { paras: ['Text!'], richParas: undefined })
      tr.setNodeAttribute(pos, 'model', model).insertText('Outer ', pos + node.nodeSize + 1)
    })
    view.dispatch(tr)
    await all(action)
    const after = await parts()
    expect(pending(after)).toEqual([])
    expect(words(after)).toEqual([word])
    expect(after['word/document.xml']).toMatch(/Text!.*Outer /)
  },
)

it.each([
  ['accept', 'new', 'old'],
  ['reject', 'old', 'new'],
] as const)(
  '%s all beside unsaved edits in the text, a table and a header: Undo, Redo and the save keep them',
  async (action, stays, goes) => {
    const { controller, parts, all, call } = await open(
      'footnote',
      ({ extraParts, extraRels, bodyXml }) => ({
        bodyXml: `${bodyXml}${PLACES['nested table']!.bodyXml}`,
        headerXml: PLACES.header!.headerXml,
        extraParts,
        extraRels,
      }),
    )
    const { editor } = controller
    editor.commands.insertContentAt(1, 'Typed ')
    let cell = 0
    editor.state.doc.descendants(
      (node, pos) => void (node.type.name === 'docTableCell' && (cell = pos)),
    )
    editor.commands.insertContentAt(
      cell + editor.state.doc.nodeAt(cell)!.nodeSize - 2,
      'In the table',
    )
    await call('get_document_context', {})
    await call('set_header_footer', { kind: 'header', text: 'Keptnew\nMine' })
    const edited = await parts()
    await all(action, 'some tracked changes stay in the file')
    const after = await parts()
    expect(pending(after)).toEqual(['word/header1.xml'])
    for (const file of [edited, after]) {
      expect(file['word/document.xml']).toMatch(/Typed .*In the table/)
      expect(file['word/header1.xml']).toContain('Mine')
    }
    const settledParts = after['word/document.xml']! + after['word/footnotes.xml']!
    expect(settledParts.split(stays)).toHaveLength(3)
    expect(settledParts).not.toContain(goes)
    editor.commands.undo()
    flushSync()
    expect(await parts()).toEqual(edited)
    editor.commands.redo()
    flushSync()
    expect(await parts()).toEqual(after)
  },
)

it.each([
  ['accept', 'new', /<w:p><w:pPr><w:jc w:val="center"\/><\/w:pPr><w:r><w:t>Mine<\/w:t>/],
  ['reject', 'old', /<w:p><w:pPr><w:jc w:val="right"\/><\/w:pPr><w:r><mc:/],
] as const)(
  '%s all settles the paragraph a text box stands in, its own words and format too',
  async (action, word, start) => {
    const { controller, parts, all } = await open('text box', ({ bodyXml }) => ({
      bodyXml: bodyXml!.replace(
        '<w:p><w:r><mc:',
        `<w:p><w:pPr><w:jc w:val="center"/><w:pPrChange ${BY}><w:pPr><w:jc w:val="right"/></w:pPr></w:pPrChange></w:pPr><w:ins ${BY}><w:r><w:t>Mine</w:t></w:r></w:ins><w:r><mc:`,
      ),
    }))
    expect(controller.revisionsElsewhere).toEqual([['body', 4]])
    await all(action)
    expect(controller.revisionsElsewhere).toEqual([])
    const after = await parts()
    expect(pending(after)).toEqual([])
    expect(words(after)).toEqual([word])
    expect(after['word/document.xml']).toMatch(start)
  },
)

it("a text box's changes are counted once when it has an older copy", async () => {
  const { controller, parts, all } = await open('text box', ({ bodyXml }) => {
    const text = /<w:txbxContent>.*<\/w:txbxContent>/.exec(bodyXml!)![0]
    const older = `<mc:Fallback><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml"><v:textbox>${text}</v:textbox></v:shape></w:pict></mc:Fallback>`
    return { bodyXml: bodyXml!.replace('</mc:AlternateContent>', `${older}$&`) }
  })
  expect(controller.revisionsElsewhere).toEqual([['body', 2]])
  await all('accept')
  expect(pending(await parts())).toEqual([])
})

it('a paragraph whose list form field goes with its change can be typed in again', async () => {
  const list =
    '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:listEntry w:val="One"/></w:ddList></w:ffData></w:fldChar></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
  const text = '<w:r><w:t>Kept</w:t></w:r>'
  const caption =
    '<w:p><w:r><w:t xml:space="preserve">Table </w:t></w:r><w:fldSimple w:instr=" DOCPROPERTY Table "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
  const bodyXml = `<w:p>${text}<w:ins ${BY}>${list}</w:ins></w:p>${PLAIN}${caption}<w:ins ${BY}><w:r><w:t>new</w:t></w:r></w:ins></w:p>${PLAIN}`
  const { controller, bytes, parts, all } = await open('text box', () => ({ bodyXml }))
  const { editor } = controller
  await all('reject')
  const { firstChild } = editor.state.doc
  expect([firstChild!.type.name, firstChild!.textContent]).toEqual(['docParagraph', 'Kept'])
  const xml = (await parts())['word/document.xml']
  expect(xml).toContain(`<w:p>${text}</w:p>${PLAIN}${caption}</w:p>${PLAIN}`)
  editor.commands.insertContentAt(5, '!')
  expect((await parts())['word/document.xml']).toContain('Kept!</w:t>')
  editor.commands.undo()
  editor.commands.undo()
  flushSync()
  expect(await parts()).toEqual(await partsOf(bytes))
})

it('a caption renamed before Reject All keeps the name and its change, and is named as left', async () => {
  const text = (words: string) => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`
  const seq = `<w:fldSimple w:instr=" DOCPROPERTY Table ">${text('1')}</w:fldSimple>`
  const ins = (inner: string) => `<w:ins ${BY}>${inner}</w:ins>`
  for (const [caption, change] of [
    [`${text('Table ')}${ins(seq)}${text(' Title')}`, ins(seq)],
    [`${text('Table ')}${seq}${text(' Title')}${ins(text(' new'))}`, ins(text(' new'))],
  ] as const) {
    const bodyXml = `<w:p>${caption}</w:p>${PLAIN}`
    const { controller, parts } = await open('text box', () => ({ bodyXml }))
    const { editor } = controller
    const { fieldDisplay } = editor.state.doc.firstChild!.attrs
    const left = fieldDisplay.left.replace('Title', 'Headcount')
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(0, 'fieldDisplay', { ...fieldDisplay, left }),
    )
    controller.setStatus('')
    controller.ribbonActions.onRejectRevision(true, placesLeft)
    await vi.waitFor(() => expect(controller.status).not.toBe(''), 15_000)
    expect(controller.status).not.toContain(ALL.reject)
    expect(editor.state.doc.firstChild!.attrs.fieldDisplay.left).toBe(left)
    const xml = (await parts())['word/document.xml']!
    expect(xml).toContain('Headcount')
    expect(xml).toContain(change)
  }
})

it('Accept All settles a pasted nested table on the page and after reopening', async () => {
  const file = await open('nested table')
  const { editor } = file.controller
  await pasteReader.ready()
  editor.commands.setNodeSelection(0)
  const { dom } = editor.view.serializeForClipboard(editor.state.selection.content())
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  editor.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent)
  const cells = (view: typeof editor) =>
    Array.from(view.view.dom.querySelectorAll('.doc-nested-table td'), (cell) => cell.textContent)
  expect(cells(editor)).toEqual(['Keptnewold', 'Keptnewold'])
  await file.all('accept')
  expect(cells(editor)).toEqual(['Keptnew', 'Keptnew'])
  const { bytes } = await file.serialize()
  expect(pending(await partsOf(bytes))).toEqual([])
  expect(cells((await fixture(bytes)).controller.editor)).toEqual(cells(editor))
})

it('a nested table copied before Accept All and pasted after it is named as left', async () => {
  const { controller, call, all } = await open('nested table')
  const { editor } = controller
  const nested = () => {
    const at: [Node, number][] = []
    editor.state.doc.descendants(
      (node, pos) => void (node.type.name === 'docNestedTable' && at.push([node, pos])),
    )
    return at[0]!
  }
  const [copied] = nested()
  await call('accept_changes', { all: true })
  expect((await call('read_revisions', {})).output).not.toContain('also stay')
  const [node, pos] = nested()
  const copy = copied.type.create(placeless(copied))
  editor.view.dispatch(editor.state.tr.insert(pos + node.nodeSize, copy))
  await all('accept', 'some tracked changes stay in the file')
})

it('a header part of any name is settled', async () => {
  const zip = await JSZip.loadAsync(await buildDocx(PLACES.header!))
  const name = Object.keys(zip.files).find((path) => /header\d*\.xml$/.test(path))!
  const own = 'header_default.xml'
  for (const path of Object.keys(zip.files)) {
    const xml = zip.files[path]!.dir ? null : await zip.file(path)!.async('string')
    if (xml?.includes(name.slice('word/'.length)))
      zip.file(path, xml.replaceAll(name.slice('word/'.length), own))
  }
  zip.file(`word/${own}`, await zip.file(name)!.async('string')).remove(name)
  const settled = await settleOutside(await zip.generateAsync({ type: 'uint8array' }), 'accept')
  const parts = await partsOf(settled!.bytes)
  expect(pending(parts)).toEqual([])
  expect(parts[`word/${own}`]).toContain('new</w:t>')
})

it('a source that cannot be read again: nothing is changed, and one message says so', async () => {
  const { controller, bytes, parts, call } = await open('header', (options) => ({
    ...options,
    bodyXml: PLACES['text box']!.bodyXml,
  }))
  const { internal } = controller.doc!.parsed
  const { originalBytes } = internal
  const before = controller.editor.getJSON()
  internal.originalBytes = new Uint8Array([1, 2, 3])
  controller.setStatus('')
  controller.ribbonActions.onAcceptRevision(true, placesLeft)
  await vi.waitFor(() => expect(controller.status).toMatch(/^Open failed: /), 15_000)
  await expect(call('accept_changes', { all: true })).rejects.toThrow(/nothing was changed/)
  internal.originalBytes = originalBytes
  expect(controller.editor.getJSON()).toEqual(before)
  expect(controller.editor.can().undo()).toBe(false)
  expect(await parts()).toEqual(await partsOf(bytes))
})

it('a place the session has edited keeps its changes and the edit, and is named', async () => {
  const { controller, parts, all, call } = await open('footnote', (options) => ({
    ...options,
    headerXml: PLACES.header!.headerXml,
  }))
  await call('set_header_footer', { kind: 'header', text: 'Keptnew\nMine' })
  await all('accept', 'some tracked changes stay in the file')
  const after = await parts()
  expect(pending(after)).toEqual(['word/header1.xml'])
  expect(after['word/header1.xml']).toContain('Mine')
  expect(controller.doc!.parsed.changesOutsideBody).toEqual({ header: 2 })
})

it.each([
  ['last section', 'word/document.xml'],
  ['header', 'word/header1.xml'],
])(
  'a new section break holds the changes it was cut with, and they are named: %s',
  async (name, part) => {
    const { controller, parts, all, call } = await open(name)
    controller.editor.commands.setTextSelection(1)
    controller.ribbonActions.onInsertSectionBreak('nextPage')
    flushSync()
    if (name === 'header') {
      await call('get_document_context', {})
      // the part after the break keeps the number of the section that was cut
      await call('set_header_footer', { kind: 'header', section: 0, linkToPrevious: false })
    }
    const before = await parts()
    expect(pending(before)).toContain(part)
    await all('accept', 'some tracked changes stay in the file')
    expect(await parts()).toEqual(before)
  },
)

it.each([
  ['accept', 'new'],
  ['reject', 'old'],
] as const)(
  '%s all settles a nested table that was typed into after another beside it was deleted',
  async (action, word) => {
    const both = /<w:tr>.*?<\/w:tr>/.exec(PLACES['nested table']!.bodyXml.split('<w:tbl>')[2]!)![0]
    const table = (cells: string) =>
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid><w:tr>${cells}</w:tr></w:tbl>`
    const plain = `<w:tc>${PLAIN}</w:tc>`
    const tracked = both.slice('<w:tr>'.length, -'</w:tr>'.length)
    const other = tracked.replace('Kept', 'Other')
    const { controller, parts, all } = await open('nested table', () => ({
      bodyXml:
        table(
          `<w:tc>${table(other + plain)}${PLAIN}${table(tracked + plain)}<w:p/></w:tc>${plain}`,
        ) + PLAIN,
    }))
    const { state, view } = controller.editor
    const at: number[] = []
    state.doc.descendants((node, pos) => void (node.type.name === 'docNestedTable' && at.push(pos)))
    // as its node view commits a cell typed in
    const model = structuredClone(state.doc.nodeAt(at[1]!)!.attrs.model)
    Object.assign(model.rows[0][1], { paras: ['Typed'], richParas: undefined })
    view.dispatch(state.tr.setNodeAttribute(at[1]!, 'model', model).delete(at[0]!, at[0]! + 1))
    await all(action)
    const after = await parts()
    expect(pending(after)).toEqual([])
    expect(words(after)).toEqual([word])
    expect(after['word/document.xml']).toContain('Typed')
  },
)

it.each([
  ['accept', 'del', 'new'],
  ['reject', 'ins', 'old'],
] as const)(
  '%s all settles the tracked rows of nested tables side by side, one typed into',
  async (action, goes, word) => {
    const by = 'w:id="7" w:author="Bob"'
    const cell = (text: string) => `<w:tc>${PLAIN.replace('Text', text)}</w:tc>`
    const row = (first: string, second: string, ...marks: string[]) =>
      `<w:tr><w:trPr>${marks.map((mark) => `<w:${mark} ${by}/>`).join('')}</w:trPr>${cell(first)}${cell(second)}</w:tr>`
    const table = (rows: string) =>
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>${rows}</w:tbl>`
    const both = /<w:ins .*<\/w:del>/.exec(PLACES['nested table']!.bodyXml)![0]
    const changed = row('Kept', 'Second').replace('</w:p>', `${both}</w:p>`)
    const stay = goes === 'del' ? 'ins' : 'del'
    const nested = [
      table(row('Gone1', 'Gone2', goes)),
      table(changed.replace('Kept', 'Beside')),
      table(
        row('Gone3', 'Gone4', 'ins', 'del') +
          row('Gone5', 'Gone6', goes) +
          row('Stays', 'Third', stay) +
          changed,
      ),
      table(row('Gone7', 'Gone8', goes)),
    ]
    const outer = (inner: string) =>
      table(`<w:tr><w:tc>${inner}<w:p/></w:tc>${cell('Right')}</w:tr>`)
    const last = `<w:p w:rsidR="00AB12CD"><w:r><w:t>Last</w:t></w:r></w:p>`
    const { controller, parts, all, serialize } = await open('nested table', () => ({
      bodyXml: outer(nested.join('')) + last,
    }))
    const { state, view } = controller.editor
    const { tr } = state
    const typed: [number, number, string][] = [
      [2, 3, 'Typed'],
      [3, 0, 'Lost'],
    ]
    let at = -1
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'docNestedTable') return
      at++
      const model = structuredClone(node.attrs.model)
      // as its node view commits a cell typed in
      for (const [table, row, paras] of typed)
        if (table === at)
          Object.assign(model.rows[row][1], { paras: [paras], richParas: undefined })
      tr.setNodeAttribute(pos, 'model', model)
    })
    view.dispatch(tr)
    const edited = await parts()
    await all(action)
    const after = await parts()
    expect(pending(after)).toEqual([])
    expect(words(after)).toEqual([word])
    const xml = after['word/document.xml']!
    expect(xml.match(/(?<=<w:t[^>]*>)[^<]+/g)!.join(' ')).toBe(
      `Beside ${word} Second Stays Third Kept ${word} Typed Right Last`,
    )
    expect(xml.replace(/ w14:paraId="\w+"/g, '')).toContain(last)
    expect(Object.keys(after).filter((name) => after[name] !== edited[name])).toEqual([
      'word/document.xml',
    ])
    const again = await fixture(new Uint8Array((await serialize()).bytes))
    expect(again.controller.revisionsElsewhere).toEqual([])
    controller.editor.commands.undo()
    flushSync()
    expect(await parts()).toEqual(edited)
    controller.editor.commands.redo()
    flushSync()
    expect(await parts()).toEqual(after)
  },
)

describe('nested tables: what is saved and settled is what stands there', () => {
  const by = (author: string) => `w:id="7" w:author="${author}"`
  const cell = (text: string, tcPr = '') =>
    `<w:tc><w:tcPr>${tcPr}</w:tcPr>${PLAIN.replace('Text', text)}</w:tc>`
  const row = (cells: string, mark = '') =>
    `<w:tr>${mark && `<w:trPr>${mark}</w:trPr>`}${cells}</w:tr>`
  const table = (...rows: string[]) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>${rows.join('')}</w:tbl>`
  const outer = (inner: string, right = '') =>
    table(`<w:tr><w:tc>${inner}<w:p/></w:tc><w:tc>${right}${PLAIN}</w:tc></w:tr>`) + PLAIN
  const ins = `<w:ins ${by('Bob')}/>`
  const del = `<w:del ${by('Ann')}/>`
  const added = `<w:cellIns ${by('Bob')}/>`
  const red = '<w:shd w:val="clear" w:fill="FF0000"/>'
  const plain = row(cell('K1') + cell('K2'))
  const struck = row(cell('D1', red) + cell('D2'), del)

  it('a deleted nested row takes its notes and comment with it', async () => {
    const notes = notesPart('footnote', [1, 2, 3])
    const note = (id: number) =>
      `<w:tc><w:p><w:r><w:footnoteReference w:id="${id}"/></w:r></w:p></w:tc>`
    const { all, serialize } = await open('comment', ({ bodyXml, extraParts, extraRels }) => ({
      bodyXml: outer(
        table(row(note(1) + `<w:tc>${bodyXml}</w:tc>`, del), row(note(2) + cell('K2'))),
      ),
      extraParts: [...notes.extraParts, ...extraParts!],
      extraRels: notes.extraRels + extraRels,
    }))
    await all('accept')
    const { bytes } = await serialize()
    const { footnotes, comments } = (await fixture(bytes)).controller.doc!.parsed
    expect(footnotes.map(({ text }) => text)).toEqual(['note 2', 'note 3'])
    expect(comments).toEqual([])
    expect(Object.values(await partsOf(bytes)).join('')).not.toMatch(/note 1|Kept/)
  })

  const start = async (bodyXml: string) => {
    const file = await open('nested table', () => ({ bodyXml, withImage: true }))
    const { editor } = file.controller
    const nested = () => {
      const found: { node: typeof editor.state.doc; pos: number }[] = []
      editor.state.doc.descendants(
        (node, pos) => void (node.type.name === 'docNestedTable' && found.push({ node, pos })),
      )
      return found
    }
    const xml = async () => (await file.parts())['word/document.xml']!
    return { ...file, editor, nested, xml }
  }
  /** the text of each cell of the nested tables, rows apart */
  const shown = (xml: string) =>
    xml
      .slice(xml.indexOf('<w:tbl>') + 7)
      .match(/<w:tbl>|<\/w:tr>|(?<=<w:t(?: [^>]*)?>)[^<]+/g)!
      .join(' ')
      .replaceAll('</w:tr>', '/')
      .replaceAll('<w:tbl>', '#')

  it.each([
    ['', 0, 1, 'A TYPED / C D /'],
    [ins, 0, 1, 'A TYPED / C D /'],
    [ins, 1, 0, 'TYPED B / C D /'],
  ])(
    'Reject All after Shift cells down %s keeps a cell typed in (%i, %i)',
    async (mark, r, c, want) => {
      const down = table(
        row(cell('NEW', added) + cell('B')),
        row(cell('A') + cell('D')),
        row(cell('C') + cell('NEW2', added), mark),
      )
      const { editor, nested, xml, all } = await start(outer(down))
      const [{ node, pos }] = nested() as [{ node: typeof editor.state.doc; pos: number }]
      const model = structuredClone(node.attrs.model)
      Object.assign(model.rows[r][c], { paras: ['TYPED'], richParas: undefined })
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'model', model))
      await all('reject')
      // B was typed over at 0, 1; A, moved down by the change, at 1, 0
      expect(shown(await xml())).toContain(`# ${want}`)
      const { rows } = nested()[0]!.node.attrs.model
      expect(
        rows
          .flat()
          .map((one: { paras: string[] }) => one.paras[0])
          .join(' '),
      ).toBe(want.replaceAll(' /', ''))
    },
  )

  it.each([
    ['', 'Words'],
    [' and a word typed', 'Typed'],
  ])('Accept All leaves out a picture deleted from a nested cell%s', async (_, text) => {
    const drawing = /<w:r>.*<\/w:r>/.exec(IMAGE_PARAGRAPH_XML)![0]
    const picture = (alt: string) =>
      drawing.replace('<a:graphic ', `<wp:docPr id="1" name="P" descr="${alt}"/>$&`)
    const word = (tag: string, rest: string) => `<w:${tag} ${by('Ann')}>${rest}</w:${tag}>`
    const old = word('del', '<w:r><w:delText>old</w:delText></w:r>')
    // the text struck before them moves the pictures' runs when it goes
    const cellOf = (gone: string) =>
      `<w:tc><w:p>${old}<w:r><w:t>Words</w:t></w:r>${picture('One')}${gone}</w:p></w:tc>`
    for (const isTracked of [false, true]) {
      const two = isTracked ? word('del', picture('Two')) : picture('Two')
      const { editor, nested, xml, all } = await start(
        outer(table(struck, row(cellOf(two) + cell('K2')))),
      )
      const [{ node, pos }] = nested() as [{ node: typeof editor.state.doc; pos: number }]
      const model = structuredClone(node.attrs.model)
      const own = model.rows[1][0]
      const runs = own.richParas[0].runs as { image?: unknown }[]
      const gonePictures = [runs.findIndex((run) => run.image)]
      Object.assign(own, {
        gonePictures,
        ...(text === 'Typed'
          ? { paras: [text], richParas: undefined }
          : { richParas: withoutPictures(own.richParas, gonePictures) }),
      })
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'model', model))
      expect((await xml()).match(/descr="\w+"/g)).toEqual(['descr="Two"'])
      // with a picture settled away no telling which is which: the table keeps its changes
      await all('accept', isTracked ? 'some tracked changes stay in the file' : ALL.accept)
      const after = await xml()
      expect(/<w:del /.test(after)).toBe(isTracked)
      expect(after).not.toContain('descr="One"')
      expect(after).toContain(`${text}</w:t>`)
      if (!isTracked) expect(after).toContain('descr="Two"')
    }
  })

  it.each(['accept', 'reject'] as const)(
    '%s all keeps a retyped nested line in its commented paragraph',
    async (mode) => {
      const same = PLAIN.replace('Text', 'Same')
      const { controller, parts, all } = await open('comment', (options) => ({
        ...options,
        bodyXml: outer(
          table(struck, row(`<w:tc>${same}${options.bodyXml}${same}${PLAIN}</w:tc>` + cell('K2'))),
        ),
      }))
      const td = controller.editor.view.dom.querySelectorAll('.doc-nested-table td')[2]!
      const [first, mine, third] = [...td.children]
      mine!.textContent = 'Same'
      first!.remove()
      third!.remove()
      td.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
      await all(mode)
      const xml = (await parts())['word/document.xml']!
      expect(xml).toMatch(
        /<w:commentRangeStart [^>]+\/><w:r><w:t[^>]*>Same<\/w:t><\/w:r><w:commentRangeEnd /,
      )
      expect(xml).toContain('w:commentReference')
    },
  )

  it.each(['accept', 'reject'] as const)(
    '%s all leaves the picture of a nested cell that was typed in on the page',
    async (mode) => {
      const typed = `<w:tc><w:p><w:r><w:t>Words</w:t></w:r>${/<w:r>.*<\/w:r>/.exec(IMAGE_PARAGRAPH_XML)![0]}</w:p></w:tc>`
      const { editor, nested, xml, all } = await start(
        outer(table(struck, row(typed + cell('K2')))),
      )
      const [{ node, pos }] = nested() as [{ node: typeof editor.state.doc; pos: number }]
      const model = structuredClone(node.attrs.model)
      const own = model.rows[1][0]
      Object.assign(own, { paras: ['Typed'], typedOver: own.richParas, richParas: undefined })
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'model', model))
      const pictures = () => editor.view.dom.querySelectorAll('.doc-nested-table img').length
      expect(pictures()).toBe(1)
      await all(mode)
      expect(pictures()).toBe(1)
      expect(await xml()).toMatch(/Typed<\/w:t>.*<w:drawing/)
    },
  )

  it.each(['accept', 'reject'] as const)(
    '%s all keeps one copy of the edited neighbour of a removed table',
    async (mode) => {
      const both = /<w:ins .*<\/w:del>/.exec(PLACES['nested table']!.bodyXml)![0]
      const removed = table(row(cell('Gone'), mode === 'accept' ? del : ins))
      const edited = table(row(cell('Kept').replace('</w:p>', both + '</w:p>') + cell('Before')))
      const { editor, xml, all } = await start(outer(PLAIN + removed + edited))
      const type = (text: string) => {
        const td = editor.view.dom.querySelectorAll('.doc-nested-table td')[2]!
        td.firstElementChild!.textContent = text
        td.dispatchEvent(new Event('input', { bubbles: true }))
        window.dispatchEvent(new Event('ai-docs-commit-tables'))
      }
      if (mode === 'accept') {
        type('First')
        type('Typed')
      }
      editor.commands.setTextSelection(4)
      expect(addRowAfter(editor.state, editor.view.dispatch)).toBe(true)
      if (mode === 'reject') {
        let last = 0
        editor.state.doc.descendants(
          (node, at) => void (node.type.name === 'docTableCell' && (last = at)),
        )
        editor.commands.setTextSelection(last + 2)
        expect(deleteRow(editor.state, editor.view.dispatch)).toBe(true)
        type('Typed')
      }
      expect(await xml()).toContain('Typed')
      await all(mode)
      const saved = await xml()
      expect(shown(saved)).toContain(`# Kept ${mode === 'accept' ? 'new' : 'old'} Typed /`)
      expect(saved.match(/>Kept</g)).toHaveLength(1)
      expect(saved).not.toMatch(/Gone|Before|<w:(ins|del) /)
    },
  )

  it('a nested table that Reject cannot settle leaves its neighbour alone', async () => {
    const merged = table(
      row(cell('G1', `<w:cellMerge ${by('Bob')} w:vMerge="rest"/>`) + cell('G2'), ins),
    )
    const beside = table(plain, row(cell('I1') + cell('I2'), ins))
    const { xml, all } = await start(outer(merged + PLAIN + beside))
    await all('reject', 'some tracked changes stay in the file')
    expect(shown(await xml())).toContain('# G1 G2 / Text # K1 K2 /')
  })

  it.each([
    ['moved in its table', true, false],
    ['moved to another table', true, true],
    ['copied', false, false],
  ])('one %s keeps its tracked rows in the file, and is settled', async (_, cut, far) => {
    const { editor, nested, xml, all } = await start(outer(table(plain, struck)) + outer(''))
    const { node, pos } = nested()[0]!
    const cells: number[] = []
    editor.state.doc.descendants(
      (one, at) => void (one.type.name === 'docTableCell' && cells.push(at)),
    )
    const tr = editor.state.tr.insert(cells[far ? 3 : 1]! + 1, node.type.create(placeless(node)))
    editor.view.dispatch(cut ? tr.delete(pos, pos + 1) : tr)
    const before = await xml()
    expect(before.match(/<w:trPr>.*?<w:del [^>]*w:author="Ann"/g)).toHaveLength(cut ? 1 : 2)
    if (cut) expect(before).toContain(red)
    await all('accept')
    expect(await xml()).toContain('K1')
    expect(await xml()).not.toMatch(/D1|<w:del /)
  })

  it('after Accept All took one away, typing and deleting act on the tables that are left', async () => {
    const [b, c] = [table(row(cell('B1', red) + cell('B2'))), table(row(cell('C1') + cell('C2')))]
    const tables = [table(struck), b, c].join(PLAIN)
    const { editor, nested, xml, all } = await start(outer(tables))
    await all('accept')
    expect(nested()).toHaveLength(2)
    const { node, pos } = nested()[0]!
    const model = structuredClone(node.attrs.model)
    Object.assign(model.rows[0][0], { paras: ['TYPED'], richParas: undefined })
    editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'model', model))
    const last = nested()[1]!.pos
    editor.view.dispatch(editor.state.tr.delete(last, last + 1))
    const saved = await xml()
    expect(shown(saved)).toContain('# TYPED B2 /')
    expect(saved).toContain(red)
    expect(saved).not.toMatch(/>(B1|C1|C2)</)
  })

  it('two alike that changed places take their own bytes along', async () => {
    const { editor, nested, xml, all } = await start(outer(table(struck) + PLAIN + table(plain)))
    const [one, two] = nested()
    const { tr } = editor.state
    tr.setNodeMarkup(one!.pos, undefined, two!.node.attrs)
    editor.view.dispatch(tr.setNodeMarkup(two!.pos, undefined, one!.node.attrs))
    const saved = await xml()
    expect(shown(saved)).toContain('# K1 K2 / Text # D1 D2 /')
    expect(saved.indexOf('FF0000')).toBeGreaterThan(saved.indexOf('K2'))
    await all('accept')
    expect(shown(await xml())).toContain('# K1 K2 / Text')
  })

  it('a table in a text box beside it is not taken for it', async () => {
    const box = PLACES['text box']!.bodyXml!.replace(
      /<w:p><w:r><w:t[^>]*>Kept.*?<\/w:p>/,
      `${table(plain)}$&`,
    )
    const { editor, xml } = await start(outer(box + table(plain, struck)))
    editor.commands.insertContentAt(3, 'Typed')
    const saved = await xml()
    expect(saved).toContain('Typed')
    expect(saved).toMatch(/<w:trPr><w:del [^>]*w:author="Ann"/)
    expect(saved).toContain(red)
  })
})

it('the settled file is compressed as the opened one was', async () => {
  const long = PLAIN.repeat(2000)
  const bytes = new Uint8Array(await buildDocx({ ...PLACES.header, bodyXml: long }))
  expect((await settleOutside(bytes, 'accept'))!.bytes.length).toBeLessThan(long.length)
})
