// SPDX-License-Identifier: Apache-2.0
// A deliberate act never blocks a save, a field the writer drops still does
// (docs/spec/docs-source-roundtrip.md, Every field written once): each act in the editor, saved
// through the save worker's handler as the page posts it.
import { parseDocx, readSections, type SaveOptions } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import { heldFields, readFields } from '@gladoffice/docs-core/editor/convert/field-check'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { Editor } from '@tiptap/core'
import { deleteColumn, deleteTable } from '@tiptap/pm/tables'
import { deleteRow } from '@gladoffice/docs-core/editor/table-ops'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { createDocxBuildHandler } from '../src/renderer/docx-build-handler'
import { fixture } from './helpers/agent-controller-fixture'
import { after, run } from './helpers/checked-save'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const field = (instr: string, result: string | null) =>
  `${mark('begin')}<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
  `${result === null ? '' : mark('separate') + run(result)}${mark('end')}`
const p = (inner: string) => `<w:p>${inner}</w:p>`
const cell = (inner: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(inner)}</w:tc>`
const table = (rows: string[][]) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${rows
    .map((cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`)
    .join('')}</w:tbl>${p(run('After'))}`

type Parsed = Awaited<ReturnType<typeof parseDocx>>
type Act = (editor: Editor, parsed: Parsed) => SaveOptions | void
type Docx = Parameters<typeof buildDocx>[0]

/** the part after `act` and a save; `writer`: the document as a faulty writer takes it */
async function save(
  docx: string | Docx,
  act: Act,
  part = 'word/document.xml',
  writer = (doc: PmNode) => doc,
): Promise<string> {
  const parsed = await parseDocx(
    await buildDocx(typeof docx === 'string' ? { bodyXml: docx } : docx),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
  })
  try {
    const opened = JSON.stringify(editor.getJSON())
    const options = act(editor, parsed)
    const doc = editor.getJSON() as PmNode
    // an act that changes nothing tests nothing
    expect(options ?? JSON.stringify(doc)).not.toBe(opened)
    const plan = pmDocToSavePlan(writer(doc), parsed.blocks, parsed.extras.elements)
    const result = await createDocxBuildHandler()(
      {
        parsedId: 1,
        parsed,
        region: 'US',
        saveBlocks: plan.saveBlocks,
        options: options ?? {},
        pmJson: { type: 'doc', content: [] },
        heldFields: heldFields(doc, options ?? {}),
        chartPatches: [],
      },
      { transfer: () => {} } as never,
    )
    if (result.kind !== 'built') throw new Error(result.kind)
    const xml = strFromU8(unzipSync(result.bytes)[part] ?? new Uint8Array())
    return part === 'word/document.xml' ? xml.slice(xml.indexOf('<w:body>')) : xml
  } finally {
    editor.destroy()
  }
}

const type: Act = (e) => void e.commands.insertContentAt(after(e, 'x'), 'typed')
const inCell =
  (command: typeof deleteColumn): Act =>
  (e) => {
    e.commands.setTextSelection(after(e, 'x', 0))
    command(e.state, e.view.dispatch)
  }

const CODES: [string, string | null][] = [
  ['DOCPROPERTY Title', 'Result'],
  ['SEQ Figure', '1'],
  ['=SUM(ABOVE)', '3'],
  ['MACROBUTTON x Click', null],
  ['QUOTE x', 'Result'],
  ['HYPERLINK "https://example.com/old"', 'Guide'],
]

it.each(CODES)('%s deleted, alone or with what it stands in, saves', async (code, shown) => {
  const name = code.split(' ')[0]!
  const rows = [
    [`${run('x')}${field(code, shown)}${run(' behind')}`, run('y')],
    [run('c'), run('d')],
  ]
  const alone: Act = (e) =>
    void e.commands.deleteRange({ from: after(e, 'x'), to: after(e, ' behind', 0) })
  for (const act of [alone, ...[deleteRow, deleteColumn, deleteTable].map(inCell)])
    expect(await save(table(rows), act)).not.toContain(name)
  // beside the same field again, which stays
  const twice = [[`${run('x')}${field(code, shown)}${run(' behind')}`, field(code, shown)]]
  expect((await save(table(twice), alone)).split(name)).toHaveLength(2)
  const whole: Act = (e) => {
    const from = e.state.doc.child(0).nodeSize
    e.view.dispatch(e.state.tr.delete(from, from + e.state.doc.child(1).nodeSize))
  }
  const body = p(run('Lead')) + p(field(code, shown)) + p(run('Last'))
  expect(await save(body, whole)).not.toContain(name)
})

it('deleting selected fields in a cell saves and Undo restores them', async () => {
  const form = field('FORMTEXT', 'Ada').replace(
    '"begin"/>',
    '"begin"><w:ffData><w:name w:val="Name"/><w:textInput/></w:ffData></w:fldChar>',
  )
  const fields = field('DOCPROPERTY Title', 'Book') + field('SEQ Figure', '2') + form
  const bodyXml = table([[run('Left ') + fields + run(' right'), run('Other')]])
  const { controller, serialize } = await fixture(await buildDocx({ bodyXml }))
  const { editor } = controller
  const saved = async () =>
    readFields(strFromU8(unzipSync((await serialize()).bytes)['word/document.xml']!))
  editor.commands.setTextSelection({ from: after(editor, 'Left '), to: after(editor, ' right', 0) })
  editor.commands.deleteSelection()
  expect(await saved()).toEqual(readFields(bodyXml.replace(fields, '')))
  editor.commands.undo()
  expect(await saved()).toEqual(readFields(bodyXml))
})

it('a link held as a field: a new address, no link, two joined into one, save', async () => {
  const link = field('HYPERLINK "https://example.com/old"', 'Guide')
  const select = (e: Editor) =>
    e.chain().setTextSelection({ from: after(e, 'Guide', 0), to: after(e, 'Guide') })
  for (const body of [p(link), table([[link, run('y')]])]) {
    const changed = await save(body, (e) => {
      select(e).setMark('link', { href: 'https://example.com/new' }).run()
    })
    expect(changed).not.toContain('example.com/old')
    expect(await save(body, (e) => void select(e).unsetMark('link').run())).not.toContain(
      'example.com/old',
    )
  }
  await save(p(`${link}${run('-')}${link}`), (e) => {
    const at = after(e, '-', 0)
    e.commands.deleteRange({ from: at, to: at + 1 })
  })
})

const part = (kind: string, xml: string, bodyXml: string, sectPrExtra = ''): Docx => ({
  bodyXml,
  sectPrExtra,
  extraRels: `<Relationship Id="rId40" Target="${kind}.xml" Type="${REL}/${kind.replace(/\d/, '')}"/>`,
  extraParts: [
    {
      path: `word/${kind}.xml`,
      contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind.replace(/\d/, '')}+xml`,
      xml,
    },
  ],
})
const notes = (...inner: string[]) =>
  part(
    'footnotes',
    `<w:footnotes xmlns:w="${W}">${inner.map((x, i) => `<w:footnote w:id="${i + 1}">${p(x)}</w:footnote>`).join('')}</w:footnotes>`,
    p(
      run('Text') +
        inner.map((_, i) => `<w:r><w:footnoteReference w:id="${i + 1}"/></w:r>`).join(''),
    ),
  )
const comments = (...inner: string[]) =>
  part(
    'comments',
    `<w:comments xmlns:w="${W}">${inner.map((x, i) => `<w:comment w:id="${i + 1}" w:author="A">${p(x)}</w:comment>`).join('')}</w:comments>`,
    p(
      run('Text') +
        inner.map((_, i) => `<w:r><w:commentReference w:id="${i + 1}"/></w:r>`).join(''),
    ),
  )
const header = (inner: string) =>
  part(
    'header1',
    `<w:hdr xmlns:w="${W}">${p(inner)}</w:hdr>`,
    p(run('Text')),
    `<w:headerReference xmlns:r="${REL}" w:type="default" r:id="rId40"/>`,
  )

it('typing on a blank line in a note keeps the page number and reference below it', async () => {
  const lines = p(run('See')) + '<w:p/>' + p(field('PAGE', '1') + field('REF Title', null))
  const doc = part(
    'endnotes',
    `<w:endnotes xmlns:w="${W}"><w:endnote w:id="1">${lines}</w:endnote></w:endnotes>`,
    p(run('Text') + '<w:r><w:endnoteReference w:id="1"/></w:r>'),
  )
  const { controller, serialize } = await fixture(await buildDocx(doc))
  controller.setNotePrompt({ kind: 'endnote', id: '1' })
  controller.submitNote(controller.endnotes[0]!.text.replace('\n\n', '\npage\n'))
  const xml = strFromU8(unzipSync((await serialize()).bytes)['word/endnotes.xml']!)
  expect(xml).toContain('>page<')
  expect(readFields(xml).fields).toEqual(readFields(lines).fields)
})

it('replacing a line break in a comment keeps the fields on the next line', async () => {
  const fields = field('REF Title', 'Plan') + run(' on page ') + field('PAGE', '1')
  const lines = p(run('See')) + p(fields)
  const doc = part(
    'comments',
    `<w:comments xmlns:w="${W}"><w:comment w:id="1" w:author="A">${lines}</w:comment></w:comments>`,
    p(run('Text') + '<w:r><w:commentReference w:id="1"/></w:r>'),
  )
  const { controller, serialize } = await fixture(await buildDocx(doc))
  controller.editComment('1', controller.comments[0]!.text.replace('\n', ' also '))
  const xml = strFromU8(unzipSync((await serialize()).bytes)['word/comments.xml']!)
  expect(xml.match(/<w:p\b/g)).toHaveLength(1)
  expect(readFields(xml)).toEqual(readFields(run('See also ') + fields))
})

it("joining three lines with spaces keeps the last line's REF in a note and a comment", async () => {
  const ref = field('REF Title', 'Plan')
  const lines = [run('See'), run('also'), ref].join('</w:p><w:p>')
  for (const doc of [notes(lines), comments(lines)]) {
    const { controller, serialize } = await fixture(await buildDocx(doc))
    const note = controller.footnotes[0]
    if (note) {
      controller.setNotePrompt({ kind: 'footnote', id: '1' })
      controller.submitNote(note.text.replaceAll('\n', ' '))
    } else controller.editComment('1', controller.comments[0]!.text.replaceAll('\n', ' '))
    const path = note ? 'word/footnotes.xml' : 'word/comments.xml'
    const xml = strFromU8(unzipSync((await serialize()).bytes)[path]!)
    expect(readFields(xml)).toEqual(readFields(run('See also ') + ref))
  }
})

it('a note, a comment or header text with a field in it, deleted, saves', async () => {
  for (const [code, shown] of CODES) {
    const inner = `${run('Lead ')}${field(code, shown)}`
    const name = code.split(' ')[0]!
    const footnotes = await save(
      notes(inner, run('Stays')),
      (_, d) => ({ footnotes: d.footnotes.slice(1) }),
      'word/footnotes.xml',
    )
    expect(footnotes).toContain('Stays')
    expect(footnotes).not.toContain(name)
    const left = await save(
      comments(inner, run('Stays')),
      (_, d) => ({ comments: d.comments.slice(1) }),
      'word/comments.xml',
    )
    expect(left).toContain('Stays')
    expect(left).not.toContain(name)
    if (shown === null) continue
    const text = { text: 'New', paras: [{ runs: [{ text: 'New' }] }] }
    const top = await save(header(inner), () => ({ header: text }), 'word/header1.xml')
    expect(top).toContain('New')
    expect(top).not.toContain(name)
  }
})

/** the document as a writer takes it that writes a field, or a link, as its text */
const dropped = (node: PmNode): PmNode => ({
  ...node,
  attrs: node.attrs?.kept ? { ...node.attrs, kept: null } : node.attrs,
  marks: node.marks?.filter((m) => !/^(?:instrField|refField|link)$/.test(m.type)),
  content: node.content?.map(dropped),
})

it.each(CODES)('%s the writer drops from a cell is refused', async (code, shown) => {
  const body = table([[`${run('x')}${field(code, shown)}`, run('y')]])
  await expect(save(body, type, undefined, dropped)).rejects.toMatchObject({
    code: 'paragraph-markup-kept',
    check: `word/document.xml: ${code}`,
  })
  expect(await save(body, type)).toContain(code.split(' ')[0])
})

it('text typed beside a field: a note and a comment keep it, a header left with its text is refused', async () => {
  const code = 'DOCPROPERTY Title'
  const inner = `${run('Lead ')}${field(code, 'Result')}`
  const text = 'Lead typed Result'
  const typedNote: Act = (_, d) => ({
    footnotes: d.footnotes.map((n) => ({ ...n, text, richParas: undefined })),
  })
  expect(await save(notes(inner), typedNote, 'word/footnotes.xml')).toContain(code)
  const typedComment: Act = (_, d) => ({ comments: d.comments.map((c) => ({ ...c, text })) })
  expect(await save(comments(inner), typedComment, 'word/comments.xml')).toContain(code)
  const typedHeader = () => ({ header: { text, paras: [{ runs: [{ text }] }] } })
  await expect(save(header(inner), typedHeader)).rejects.toMatchObject({
    check: `word/header1.xml: ${code}`,
  })
})
