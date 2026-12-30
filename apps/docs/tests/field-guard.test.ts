// SPDX-License-Identifier: Apache-2.0
// The save's field check (docs/spec/docs-source-roundtrip.md, Every field written once): the
// written file has the fields the document holds, or the save refuses.
import { PAGE_MARK, parseDocx, readSections } from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  pmDocToSavePlan,
  type PmNode,
} from '@gladoffice/docs-core/editor/convert'
import {
  checkFields,
  heldFields,
  readFields,
} from '@gladoffice/docs-core/editor/convert/field-check'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { Editor } from '@tiptap/core'
import { deleteColumn } from '@tiptap/pm/tables'
import { deleteRow } from '@gladoffice/docs-core/editor/table-ops'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { runDocxBuild } from '../src/renderer/docx-build-jobs'
import { insertTableAt } from '../src/renderer/insert-actions'
import { after, editAndSave, finisher, run, saved } from './helpers/checked-save'
import { box, run as plain } from './helpers/cell-file'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** a complex field with instruction `instr` showing `result`; `begin`: the begin's attributes */
const field = (instr: string, result: string, begin = '') =>
  `<w:r><w:fldChar w:fldCharType="begin"${begin}/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}` +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
/** `IF {inner} > 2 "yes" "no"` showing `result` */
const ifField = (inner: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> IF </w:instrText></w:r>${inner}` +
  `<w:r><w:instrText xml:space="preserve"> > 2 "yes" "no" </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const simple = (instr: string, shown: string) =>
  `<w:fldSimple w:instr="${instr}"><w:r><w:t>${shown}</w:t></w:r></w:fldSimple>`
/** `xml` with its first outermost complex field written as its result (a writer that freezes it) */
const frozen = (xml: string) => {
  const begin = xml.search(/<w:r><w:fldChar w:fldCharType="begin"/)
  let depth = 0
  for (const m of xml.slice(begin).matchAll(/w:fldCharType="(begin|separate|end)"/g)) {
    depth += m[1] === 'begin' ? 1 : m[1] === 'end' ? -1 : 0
    if (depth) continue
    const end = begin + m.index! + xml.slice(begin + m.index!).indexOf('</w:r>') + 6
    const inner = xml.slice(begin, end)
    const result = inner.slice(
      inner.lastIndexOf('"separate"/></w:r>') + 18,
      inner.lastIndexOf('<w:r>'),
    )
    return xml.slice(0, begin) + result + xml.slice(end)
  }
  return xml
}

/** the paragraph holding `text` aligned `align` */
const align = (editor: Editor, text: string, to = 'center') => {
  const $at = editor.state.doc.resolve(after(editor, text, 0))
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup($at.before($at.depth), undefined, {
      ...$at.parent.attrs,
      align: to,
    }),
  )
}
const cell = (inner: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>${inner}</w:p></w:tc>`
const table = (rows: string[][]) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${rows
    .map((cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`)
    .join('')}</w:tbl><w:p>${run('After')}</w:p>`
/** a field the editor models put at `at`, showing `text` */
const modeled = (editor: Editor, at: number, instr: string, text: string) =>
  editor.commands.insertContentAt(at, {
    type: 'text',
    text,
    marks: [{ type: 'instrField', attrs: { instr } }],
  })

/** a document with a part `path` of relationship `type` holding `xml`, referenced by `ref` */
const withPart = (path: string, type: string, xml: string, ref = '', body = run('Text')) =>
  buildDocx({
    bodyXml: `<w:p>${body}</w:p>`,
    extraParts: [
      {
        path,
        xml,
        contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml`,
      },
    ],
    extraRels: `<Relationship Id="rIdX" Type="${REL}/${type}" Target="${path.replace('word/', '')}"/>`,
    sectPrExtra: ref,
  })
const hf = (kind: 'header' | 'footer', inner: string) =>
  withPart(
    `word/${kind}1.xml`,
    kind,
    `<w:${kind === 'header' ? 'hdr' : 'ftr'} xmlns:w="${W}"><w:p>${inner}</w:p></w:${kind === 'header' ? 'hdr' : 'ftr'}>`,
    `<w:${kind}Reference w:type="default" r:id="rIdX"/>`,
  )
const notesXml = (byId: Record<string, string>) =>
  `<w:footnotes xmlns:w="${W}">${Object.entries(byId)
    .map(([id, inner]) => `<w:footnote w:id="${id}"><w:p>${inner}</w:p></w:footnote>`)
    .join('')}</w:footnotes>`
const notes = (byId: Record<string, string>) =>
  withPart(
    'word/footnotes.xml',
    'footnotes',
    notesXml(byId),
    '',
    `${run('Text')}${Object.keys(byId)
      .map((id) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`)
      .join('')}`,
  )
/** `bytes` with the part `path` changed by `edit` */
const partAfter = (bytes: Uint8Array, path: string, edit: (xml: string) => string) => {
  const files = unzipSync(bytes)
  files[path] = strToU8(edit(strFromU8(files[path]!)))
  return zipSync(files)
}
const NAME_END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
const refusal = { code: 'paragraph-markup-kept' }

const codesOf = (xml: string) => readFields(xml).fields.map((f) => f.code)

describe('the fields of a part', () => {
  it('reads formulas, captions, IF, form fields and locked fields, under any prefix', () => {
    const xml =
      field('=50*40', '2000') +
      simple(' SEQ Figure \\* ARABIC ', '1') +
      ifField(field('=A10', '3'), 'yes') +
      field('FORMTEXT', 'x').replace(
        '"begin"/>',
        '"begin"><w:ffData><w:name w:val="F"/></w:ffData></w:fldChar>',
      ) +
      field('DATE \\@ "d.M.yyyy"', '7.12.2026', ' w:fldLock="true"')
    const expected = [
      '=50*40',
      'SEQ Figure \\* ARABIC',
      '=A10',
      'IF > 2 "yes" "no"',
      'FORMTEXT',
      'locked DATE \\@ "d.M.yyyy"',
    ]
    expect(codesOf(xml)).toEqual(expected)
    const wml = xml.replace(/(<\/?)w:/g, '$1wml:').replace(/ w:/g, ' wml:')
    expect(codesOf(wml)).toEqual(expected)
  })

  it('a file without field markup is not read further', async () => {
    const source = await buildDocx({ bodyXml: `<w:p>${run('Text')}</w:p>` })
    expect(() => checkFields(source, new Uint8Array(), {})).not.toThrow()
  })
})

describe('a field the document holds, lost by the writer, refuses', () => {
  it.each([
    ['a formula', field('=50*40', '2000')],
    ['a caption number', field('SEQ Abbildung \\* ARABIC', '1')],
    ['an IF', field('IF 1 = 1 "yes" "no"', 'yes')],
    ['an IF holding a formula', ifField(field('=E2', '3'), 'a')],
    [
      'a text form field',
      field('FORMTEXT', 'x').replace(
        '"begin"/>',
        '"begin"><w:ffData><w:name w:val="Text1"/></w:ffData></w:fldChar>',
      ),
    ],
    ['a locked DATE', field('DATE', '2026', ' w:fldLock="true"')],
  ])('%s written as its text refuses', async (_, inner) => {
    // in a cell: a body paragraph holding most of these is copied as read, never written anew
    const outcome = await editAndSave(
      table([[`${run('Before ')}${inner}${run(' after')}`, run('x')]]),
      () => {},
      finisher(frozen),
    )
    expect(outcome.refused).toMatch(/^word\/document\.xml: /)
  })

  it('a locked DATE written unlocked refuses', async () => {
    const outcome = await editAndSave(
      table([[field('DATE', '2026', ' w:fldLock="true"'), run('x')]]),
      () => {},
      finisher((xml) => xml.replace(' w:fldLock="true"', '')),
    )
    expect(outcome.refused).toMatch(/locked DATE/)
  })

  it('a link folded into a field in a table cell, written as plain text, refuses', async () => {
    const link = field('HYPERLINK "https://example.com/guide"', 'User guide')
    // a writer that writes a table cell's folded link as its text
    const asText = finisher((xml) =>
      xml.replace(/<w:r><w:(?:fldChar|instrText)\b(?:(?!<\/w:r>)[^])*<\/w:r>/g, ''),
    )
    const outcome = await editAndSave(
      table([[link, run('x')]]),
      (editor) => align(editor, 'User guide'),
      asText,
    )
    expect(outcome.refused).toMatch(/HYPERLINK "https:\/\/example.com\/guide"/)
  })

  it('a link folded into a field, its paragraph centred, saves as the field', async () => {
    const link = field('HYPERLINK "https://example.com/guide"', 'User guide')
    const out = saved(await editAndSave(`<w:p>${link}</w:p>`, (e) => align(e, 'User guide')))
    expect(out.xml).toMatch(/<w:instrText[^>]*> HYPERLINK "https:\/\/example.com\/guide" </)
  })

  it('a footer link held as a HYPERLINK field, written as its text, refuses', async () => {
    const source = await hf('footer', field('HYPERLINK "https://example.com/guide"', 'Guide'))
    expect(() => checkFields(source, partAfter(source, 'word/footer1.xml', frozen), {})).toThrow(
      expect.objectContaining(refusal),
    )
  })

  const numbered = { text: `Page ${PAGE_MARK}`, pageNumber: true }
  const lose = finisher(frozen, 'word/footer1.xml')

  it('the page number of a footer, lost by the writer, refuses, edited or not', async () => {
    for (const code of ['PAGE', 'PAGE \\* MERGEFORMAT']) {
      const source = await hf('footer', run('Page ') + field(code, '1'))
      for (const options of [undefined, { footer: numbered }]) {
        saved(await editAndSave(source, () => options))
        const outcome = await editAndSave(source, () => options, lose)
        expect(outcome.refused).toMatch(/^word\/footer1\.xml: PAGE/)
      }
    }
  })

  it('a page number the person took out of a footer, or replaced by its digit, saves', async () => {
    const source = await hf('footer', field('PAGE', '1') + run(' of ') + field('PAGE', '1'))
    for (const footer of [{ text: '1' }, { text: '' }, numbered])
      saved(await editAndSave(source, () => ({ footer })))
    // the first page's number stays, the other footer's goes
    saved(await editAndSave(source, () => ({ footer: { text: '1' }, footerFirst: numbered })))
    // a deletion of it that another author tracked, accepted
    const struck = `<w:del w:id="1" w:author="Ann">${field('PAGE', '1').replaceAll('w:instrText', 'w:delInstrText').replaceAll('w:t>', 'w:delText>').replaceAll('<w:t ', '<w:delText ')}</w:del>`
    const tracked = await hf('footer', run('Plain') + struck)
    const footer = { text: 'Plain', keepContent: true, revisionsResolved: [{ mode: 'accept' }] }
    const { bytes } = saved(
      await editAndSave(tracked, () => ({ footer }) as Parameters<typeof heldFields>[1]),
    )
    expect(strFromU8(unzipSync(bytes)['word/footer1.xml']!)).not.toContain('PAGE')
  })

  it('a note holding a MERGEFIELD, written without it, refuses', async () => {
    const source = await notes({ '1': field('MERGEFIELD Name', '«Name»') })
    expect(() => checkFields(source, partAfter(source, 'word/footnotes.xml', frozen), {})).toThrow(
      expect.objectContaining(refusal),
    )
  })

  it('a reference in a cell text box written as text refuses', async () => {
    const body = table([[box('Name').replace(plain('Name'), field('REF Title', 'Plan')), run('x')]])
    const outcome = await editAndSave(body, () => {}, finisher(frozen))
    expect(outcome.refused).toContain('REF Title')
  })

  it('a formula column deleted saves', async () => {
    const outcome = await editAndSave(
      table([[field('=SUM(ABOVE)', '0'), field('DATE', '2026')]]),
      (editor) => {
        editor.commands.setTextSelection(after(editor, '0'))
        deleteColumn(editor.state, editor.view.dispatch)
      },
    )
    expect(codesOf(saved(outcome).xml)).toEqual(['DATE'])
  })
})

describe('a field whose paragraph can be edited', () => {
  const nested = ifField(field('MERGEFIELD Sum', '3'), 'yes')
  it.each([
    ['a citation', field('CITATION Lee24 \\l 1033', '(Lee, 2024)')],
    ['a MERGEFIELD', field('MERGEFIELD Name', '«Name»')],
    ['a simple MERGEFIELD', simple('MERGEFIELD Name', '«Name»')],
    ['a MERGEREC', field('MERGEREC', '1')],
    ['a NEXT', field('NEXT', '')],
    ['an ASK', field('ASK Who "Who?"', 'Ann')],
    ['a FILLIN', field('FILLIN "Who?"', 'Ann')],
    ['a SET', field('SET Who "Ann"', '')],
    ['a TA', field('TA \\l "Case" \\c 1', '')],
    ['an IF over a merge field', nested],
  ])('%s: deleting it saves, its paragraph and its text', async (_name, inner) => {
    const body = `<w:p>${run('Before ')}${inner}${run(' after')}</w:p><w:p>${run('Last')}</w:p>`
    const whole = saved(
      await editAndSave(body, (editor) => {
        editor.commands.deleteRange({ from: 0, to: editor.state.doc.firstChild!.nodeSize })
      }),
    )
    expect(whole.xml).not.toContain('w:instrText')
    const text = saved(
      await editAndSave(body, (editor) => {
        editor.commands.deleteRange({
          from: after(editor, 'Before '),
          to: after(editor, ' after', 0),
        })
      }),
    )
    expect(text.xml).not.toMatch(/w:instrText|w:fldSimple/)
  })
})

describe('the recovery copy', () => {
  it('a document the field guard refuses still gets its recovery copy', async () => {
    const source = await buildDocx({
      bodyXml: table([[field('=SUM(ABOVE)', '0'), field('DATE', '2026')]]),
    })
    const parsed = await parseDocx(source)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as never,
    })
    try {
      // a refused save: the check asks for the fields held before the column went
      const held = heldFields(editor.getJSON() as PmNode)
      editor.commands.setTextSelection(after(editor, '0'))
      deleteColumn(editor.state, editor.view.dispatch)
      const pmJson = editor.getJSON() as PmNode
      const plan = pmDocToSavePlan(pmJson, parsed.blocks, parsed.extras.elements)
      const build = (recovery?: boolean) =>
        runDocxBuild({
          parsed,
          saveBlocks: plan.saveBlocks,
          options: {},
          pmJson,
          heldFields: held,
          chartPatches: [],
          recovery,
        })
      await expect(build()).rejects.toMatchObject(refusal)
      // the copy holds the edit: the formula column is gone, the DATE column stays
      const copy = strFromU8(unzipSync(await build(true))['word/document.xml']!)
      expect(copy).not.toMatch(/=SUM\(ABOVE\)/)
      expect(copy).toMatch(/DATE/)
    } finally {
      editor.destroy()
    }
  })
})

describe('edits that keep every field save (review round 3)', () => {
  it('a header holding a running head, a page number and a DATE put beside it, saves', async () => {
    const out = saved(
      await editAndSave({ bodyXml: `<w:p>${run('Text')}</w:p>` }, () => ({
        header: {
          text: `H ${PAGE_MARK} 2026`,
          paras: [
            {
              runs: [
                { text: 'H', instrField: 'STYLEREF "Heading 1"' },
                { text: ` ${PAGE_MARK} ` },
                { text: '2026', instrField: 'DATE' },
              ],
            },
          ],
        },
      })),
    )
    expect(out.bytes.length).toBeGreaterThan(0)
    const source = await hf('header', field('STYLEREF "Heading 1"', 'H'))
    const written = partAfter(source, 'word/header1.xml', (xml) =>
      xml.replace('</w:p>', `${field('PAGE', '1')}${field('DATE', '2026')}</w:p>`),
    )
    expect(() => checkFields(source, written, {})).not.toThrow()
  })

  it('Enter between two fields saves', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('Today ')}${field('DATE', '2026')}${run(' at ')}${field('TIME', '12:00')}</w:p>`,
        (editor) => {
          editor.commands.setTextSelection(after(editor, ' at', 0))
          editor.commands.splitBlock()
        },
      ),
    )
    expect(out.xml.match(/<w:p[ >]/g)).toHaveLength(2)
  })

  it('a new table with a field in each of two cells saves', async () => {
    saved(
      await editAndSave(`<w:p>${run('Text')}</w:p>`, (editor) => {
        editor.commands.setTextSelection(after(editor, 'Text'))
        insertTableAt(editor, 1, 2)
        const cells: number[] = []
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'docTableCell') cells.push(pos + 2)
        })
        modeled(editor, cells[1]!, 'TIME', '12:00')
        modeled(editor, cells[0]!, 'DATE', '2026')
      }),
    )
  })

  it('a plain row deleted above a total row, its formula kept, saves', async () => {
    const out = saved(
      await editAndSave(
        table([
          [run('0'), run('0')],
          ['<w:r><w:rPr><w:b/></w:rPr><w:t>0</w:t></w:r>', field('=SUM(ABOVE)', '0')],
        ]),
        (editor) => {
          editor.commands.setTextSelection(after(editor, '0'))
          deleteRow(editor.state, editor.view.dispatch)
        },
      ),
    )
    expect(out.xml).toMatch(/=SUM\(ABOVE\)/)
  })

  it('deleting a note with PAGE and typing Appendix 1 in another saves', async () => {
    const source = await notes({ '1': field('PAGE', '1'), '2': run('Plain') })
    const written = partAfter(source, 'word/footnotes.xml', () =>
      notesXml({ '1': run('Appendix 1') }),
    )
    expect(() => checkFields(source, written, {})).not.toThrow()
  })

  it('notes renumbered, a MERGEFIELD kept in its note, save', async () => {
    const merge = field('MERGEFIELD Name', '«Name»')
    const source = await notes({ '1': merge, '2': run('Plain') })
    const written = partAfter(source, 'word/footnotes.xml', () =>
      notesXml({ '1': run('New'), '2': merge, '3': run('Plain') }),
    )
    expect(() => checkFields(source, written, {})).not.toThrow()
  })

  const NAME = field('MERGEFIELD Name', 'Ann')
  const RULE = ifField(field('MERGEFIELD Sex', 'm'), 'Result')
  const part = (e: Editor) => ({ from: after(e, 'Result', 2), to: after(e, 'Result', 4) })
  const inResult: [string, (e: Editor) => void][] = [
    ['formatted in part', (e) => void e.chain().setTextSelection(part(e)).setMark('bold').run()],
    [
      'commented in part',
      (e) => void e.chain().setTextSelection(part(e)).setMark('comment', { ids: '9' }).run(),
    ],
    ['with text typed into it', (e) => e.view.dispatch(e.state.tr.insertText('new', part(e).from))],
  ]
  const FIELDS: [string, number][] = [
    [field('MERGEFIELD Name', 'Result'), 1],
    [field('REF Total \\h', 'Result'), 1],
    [field('PAGE', 'Result'), 1],
    [field('DATE', 'Result'), 1],
    [RULE, 2],
  ]
  it.each(inResult)('a field %s is written once, its nested ones too', async (_name, act) => {
    for (const [xml, count] of FIELDS)
      for (const body of [`<w:p>${run('Dear ')}${xml}</w:p>`, table([[xml, run('x')]])]) {
        const outcome = saved(await editAndSave(body, act))
        expect(codesOf(outcome.xml)).toHaveLength(count)
        expect(outcome.xml.split('"end"')).toHaveLength(count + 1)
      }
  })

  it('a link on part of a result, and a rule copied or split with Enter, save', async () => {
    for (const [xml] of FIELDS)
      for (const act of [
        (e: Editor) =>
          void e.chain().setTextSelection(part(e)).setMark('link', { href: 'http://x.y/' }).run(),
        (e: Editor) => e.view.dispatch(e.state.tr.insert(0, e.state.doc.child(0))),
        (e: Editor) => void e.chain().setTextSelection(part(e).from).splitBlock().run(),
      ])
        saved(await editAndSave(`<w:p>${run('Dear ')}${xml}</w:p>`, act))
  })

  it('a field that ends in a later paragraph of a cell gains no empty field at a save', async () => {
    const open = field('REF Total \\h', 'one').replace(NAME_END, '')
    let bytes = await buildDocx({
      bodyXml: table([[`${open}</w:p><w:p>${run('two')}${NAME_END}`, run('x')]]),
    })
    for (let round = 0; round < 3; round++) {
      const outcome = saved(
        await editAndSave(bytes, (e) => void e.commands.insertContentAt(after(e, 'tw'), 'Z')),
      )
      bytes = outcome.bytes
      expect(outcome.xml.split('"begin"')).toHaveLength(2)
      expect(outcome.xml.split('"end"')).toHaveLength(2)
    }
  })

  it('a field the person copies, or whose result Enter splits, saves', async () => {
    const body = `<w:p>${run('Dear ')}${NAME}</w:p>${table([[NAME, run('x')]])}`
    const copied = await editAndSave(body, (e) => {
      const { doc, tr } = e.state
      e.view.dispatch(tr.insert(doc.content.size, doc.child(0)))
    })
    expect(codesOf(saved(copied).xml)).toHaveLength(3)
    const split = await editAndSave(body, (e) => {
      e.commands.setTextSelection(after(e, 'Ann', 2))
      e.commands.splitBlock()
    })
    expect(codesOf(saved(split).xml)).toHaveLength(3)
  })

  it('a field lost in one place and the same written twice elsewhere passes (a known limit)', async () => {
    const merge = field('MERGEFIELD Customer', '«Customer»')
    const outcome = await editAndSave(
      `<w:p>${run('Bill ')}${merge}</w:p><w:p>${run('Ship ')}${merge}</w:p>`,
      () => {},
      finisher((xml) => frozen(xml).replace('Ship </w:t></w:r>', `Ship </w:t></w:r>${merge}`)),
    )
    saved(outcome)
  })
})

describe('edits that keep every field save (review round 4)', () => {
  it('a link to a bookmark, its paragraph centred, saves as the field', async () => {
    const link = field('HYPERLINK "#Appendix"', 'Appendix')
    const out = saved(await editAndSave(`<w:p>${link}</w:p>`, (e) => align(e, 'Appendix')))
    expect(out.xml).toMatch(/<w:instrText[^>]*> HYPERLINK "#Appendix" </)
  })

  it('a lowercase equation in a table cell, its paragraph centred, saves', async () => {
    saved(await editAndSave(table([[field('eq \\f(1,2)', '½'), run('x')]]), (e) => align(e, 'x')))
  })

  it('a link whose quoted target holds two spaces, its paragraph centred, saves', async () => {
    const link = field('HYPERLINK "file:///Shared/Budget  Final.docx"', 'Budget')
    saved(await editAndSave(`<w:p>${link}</w:p>`, (e) => align(e, 'Budget')))
    expect(codesOf(field('DOCPROPERTY  "A  B"', 'x'))).toEqual(['DOCPROPERTY "A  B"'])
  })

  it('a field-stored link given a new target saves', async () => {
    const link = field('HYPERLINK "https://example.com/old"', 'Guide')
    const outcome = await editAndSave(`<w:p>${link}</w:p>`, (editor) => {
      editor.commands.setTextSelection({
        from: after(editor, 'Guide', 0),
        to: after(editor, 'Guide'),
      })
      editor.commands.setMark('link', { href: 'https://example.com/new' })
    })
    expect(saved(outcome).xml).not.toMatch(/example\.com\/old/)
  })

  it('two field-stored links to one target joined into one save', async () => {
    const url = 'HYPERLINK "https://example.com/guide"'
    const outcome = await editAndSave(
      `<w:p>${field(url, 'User')}${run('-')}${field(url, 'Guide')}</w:p>`,
      (editor) => {
        const at = after(editor, '-', 0)
        editor.commands.deleteRange({ from: at, to: at + 1 })
      },
    )
    expect(codesOf(saved(outcome).xml)).toEqual([url])
  })

  /** a body's text with its fields as {code|result}, deleted text in [], paragraphs ended by / */
  const shape = (xml: string) =>
    [
      ...xml.matchAll(
        /"(begin|separate|end)"|<\/w:(p|del)>|<w:del |<w:(?:t|delText|instrText|delInstrText)(?: [^>]*)?>([^<]*)/g,
      ),
    ]
      .map((m) =>
        m[3] === undefined
          ? ({ begin: '{', separate: '|', end: '}', p: '/', del: ']' }[m[1] ?? m[2] ?? ''] ?? '[')
          : m[3].trim(),
      )
      .join('')
  const KINDS = [
    'MERGEFIELD Name',
    'REF Total \\h',
    'PAGE',
    'DATE',
    'DOCPROPERTY Title',
    'CITATION Lee24',
    'ADDIN ZOTERO_BIBL CSL_BIBLIOGRAPHY',
    'HYPERLINK "https://example.com/a"',
    'TOC \\o "1-3"',
    'BIBLIOGRAPHY',
  ]

  it.each(KINDS)(
    '%s over three paragraphs of a cell, one typed in five times, saves',
    async (code) => {
      const whole = `${run('Lead ')}${field(code, 'Line one</w:t></w:r></w:p><w:p><w:r><w:t>Line two</w:t></w:r></w:p><w:p><w:r><w:t>Line three')}${run(' tail')}`
      for (const line of ['one', 'two', 'three']) {
        let bytes: Uint8Array | string = table([[whole, run('x')]])
        let xml = ''
        for (let i = 0; i < 5; i++)
          ({ xml, bytes } = saved(
            await editAndSave(bytes, (e) =>
              e.view.dispatch(e.state.tr.insertText('Z', after(e, line, 0))),
            ),
          ))
        const text = `Lead{${code}|Line one/Line two/Line three}tail/`.replace(line, `ZZZZZ${line}`)
        expect(shape(xml)).toContain(text)
      }
    },
  )

  it.each(KINDS)(
    'part of a %s deleted under Track Changes leaves its two ends outside',
    async (code) => {
      for (const [from, to, left] of [
        [0, 2, '[Re]sult'],
        [4, 6, 'Resu[lt]'],
      ] as const) {
        const first = await editAndSave(
          table([[run('Lead ') + field(code, 'Result'), run('x')]]),
          (e) => {
            Object.assign(e.storage.trackChanges, { enabled: true, author: 'Ann' })
            const at = after(e, 'Result', 0)
            e.view.dispatch(e.state.tr.delete(at + from, at + to))
          },
        )
        const again = await editAndSave(saved(first).bytes, (e) =>
          e.view.dispatch(e.state.tr.insertText('Z', after(e, 'x'))),
        )
        for (const outcome of [first, again])
          expect(shape(saved(outcome).xml)).toContain(`Lead{${code}|${left}}/`)
      }
    },
  )

  /** one letter typed at `text`, saved: the body's shape */
  const typedAt = async (body: string, text: string, offset?: number) => {
    const act = (e: Editor) => e.view.dispatch(e.state.tr.insertText('Z', after(e, text, offset)))
    return shape(saved(await editAndSave(body, act)).xml)
  }
  const code = (instr: string) =>
    `<w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r>`
  const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`

  it('a cell paragraph whose field has its code run on into the next one keeps begin and code', async () => {
    const rule =
      `${run('Lead ')}${mark('begin')}${code(' IF ')}${field('MERGEFIELD Sex', 'm')}${code('= "m" "Dear Sir,')}</w:p>` +
      `<w:p>${code('We write." "" ')}${mark('separate')}${run('Dear Sir,')}</w:p><w:p>${run('We write.')}${mark('end')}`
    const text = 'Lead{IF{MERGEFIELD Sex|m}= "m" "Dear Sir,/We write." ""|Dear Sir,/We write.}/'
    const body = table([[rule, run('x')]])
    expect(await typedAt(body, 'Lead', 0)).toContain(text.replace('Lead', 'ZLead'))
    expect(await typedAt(body, 'Dear', 0)).toContain(text.replace('|Dear', '|ZDear'))
    expect(await typedAt(body, 'We', 0)).toContain(text.replace('/We write.}', '/ZWe write.}'))
  })

  it('a field in the result of a link, or of a field over several paragraphs, keeps its text', async () => {
    const see = run('see ') + field('REF x \\h', 'Table 3') + run(' there')
    const link = field('HYPERLINK "https://example.com/a"', 'LINK').replace(run('LINK'), see)
    const long = (inner: string) =>
      field('INCLUDETEXT "a.docx"', 'LINK').replace(
        run('LINK'),
        `${inner}</w:p><w:p>${run('Second')}`,
      )
    // the field stays too, as in the file
    for (const inner of [link, long(see), long(link)])
      expect(await typedAt(table([[inner, run('x')]]), 'ee ', 0)).toContain(
        '|sZee{REF x \\h|Table 3}there',
      )
    expect(await typedAt(`<w:p>${link}</w:p>`, 'ee ', 0)).toContain(
      '|sZee{REF x \\h|Table 3}there}/',
    )
  })

  const enter = (e: Editor) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    e.view.someProp('handleKeyDown', (handler) => handler(e.view, event))
  }

  it.each(KINDS)('text typed behind a %s, or after Enter there, is outside it', async (code) => {
    const line = run('Lead ') + field(code, 'Result')
    // a paragraph of the body with one of these is not editable
    const own = /^(?:DOCPROPERTY|TOC|BIBLIOGRAPHY)/.test(code) ? [] : [`<w:p>${line}</w:p>`]
    for (const body of [...own, table([[line, run('x')]])]) {
      expect(await typedAt(body, 'Result')).toContain('Result}Z/')
      const entered = await editAndSave(body, (e) => {
        e.commands.setTextSelection(after(e, 'Result'))
        enter(e)
        e.view.dispatch(e.state.tr.insertText('mine'))
      })
      expect(shape(saved(entered).xml)).toContain('Result}/mine/')
    }
  })

  it('a line begun behind the last word of a field over several paragraphs is outside it', async () => {
    const lines = field('INCLUDETEXT "a.docx"', `One</w:t></w:r></w:p><w:p><w:r><w:t>Two`)
    const outcome = await editAndSave(table([[lines, run('x')]]), (e) => {
      e.commands.setTextSelection(after(e, 'Two'))
      enter(e)
      e.view.dispatch(e.state.tr.insertText('mine'))
    })
    expect(shape(saved(outcome).xml)).toContain('|One/Two}/mine/')
  })

  it('bytes written as read are not unpacked', () => {
    const notAZip = strToU8('fldChar')
    expect(() => checkFields(notAZip, notAZip.slice(), {})).not.toThrow()
  })
})
