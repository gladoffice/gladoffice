// SPDX-License-Identifier: Apache-2.0
// A content control inside a table cell is never dropped silently
// (docs/spec/docs-source-roundtrip.md): edits the cell patch writes keep it, and a change that
// would build the row again without it refuses the save.
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { inheritTableFormatting } from '@gladoffice/docs-core/ai/inherit-formatting'
import { patchableRows } from '@gladoffice/docs-core/editor/convert/pm-table-model'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { t } from '@gladoffice/docs-core/i18n/locale'

const BODY =
  '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
  '<w:sdt><w:sdtPr><w:alias w:val="Customer"/></w:sdtPr><w:sdtContent>' +
  '<w:p><w:r><w:t>Alice</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
  '<w:p><w:r><w:t>Notes</w:t></w:r></w:p>' +
  '</w:tc></w:tr></w:tbl><w:p/>'

/** a drop cap in a cell: only a rebuilt row can write it */
/** what no patch writes */
const DROP = { textDirection: 'tbRl' }
const LIST = { kind: 'bullet', numId: '1', ilvl: 0 }

const OUTER = '<w:sdt><w:sdtPr><w:alias w:val="Outer"/></w:sdtPr><w:sdtContent>'
const OUTER_END = '</w:sdtContent></w:sdt>'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

/** a repeating section: the control is around the row, no cell holds one */
const SECTION_BODY =
  '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
  '<w:sdt><w:sdtPr><w:alias w:val="Items"/></w:sdtPr><w:sdtContent>' +
  '<w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc></w:tr>' +
  '</w:sdtContent></w:sdt></w:tbl><w:p/>'

async function open(bodyXml = BODY) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  const textAt = (text: string) => {
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text === text) at = pos
    })
    return at
  }
  const save = async (recovery?: boolean) => {
    const doc = editor.getJSON() as PmNode
    const plan = pmDocToSavePlan(doc, parsed.blocks, undefined, undefined, undefined, recovery)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    return (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  }
  return { editor, textAt, save }
}

describe('a table cell holding a content control', () => {
  it('typing and Enter in a cell holding a content control keep the control', async () => {
    const { editor, textAt, save } = await open()
    editor.view.dispatch(editor.state.tr.insertText('Jane ', textAt('Alice')))
    editor.commands.setTextSelection(textAt('Notes') + 2)
    editor.commands.splitBlock()
    const xml = await save()
    expect(xml).toContain('<w:alias w:val="Customer"/>')
    expect(xml).toMatch(/<w:sdtContent><w:p\b[^>]*>(?:(?!<\/w:p>).)*Jane Alice/s)
  })

  const ROW =
    '<w:tr w:rsidR="00AA0001"><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>' +
    '<w:sdt><w:sdtPr><w:alias w:val="City"/></w:sdtPr><w:sdtContent>' +
    '<w:p w:rsidR="00AA0002"><w:proofErr w:type="spellStart"/><w:r><w:t>Leeds</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
    '<w:p w:rsidR="00AA0003"><w:pPr><w:keepNext/></w:pPr><w:bookmarkStart w:id="7" w:name="here"/>' +
    '<w:r w:rsidR="00AA0004"><w:t>Site</w:t></w:r><w:bookmarkEnd w:id="7"/></w:p></w:tc></w:tr>'
  const TWO_ROWS = BODY.replace('</w:tr>', `</w:tr>${ROW}`)
  const rowOf = (xml: string) =>
    /<w:tr w:rsidR="00AA0001">.*?<\/w:tr>/s.exec(xml)![0].replace(/ w14:paraId="[^"]*"/g, '')
  const attr = (editor: Editor, at: number, attrs: object, type?: string) =>
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, type ? editor.schema.nodes[type] : undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        ...attrs,
      }),
    )
  const deleteFirstRow = (editor: Editor) => {
    const table = editor.state.doc.firstChild!
    editor.view.dispatch(editor.state.tr.delete(1, 1 + table.firstChild!.nodeSize))
  }

  it('a paragraph setting changed in a cell changes that setting only', async () => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, { align: 'center', spaceAfter: 120 })
    expect(rowOf(await save())).toBe(
      ROW.replace('<w:keepNext/>', '<w:keepNext/><w:spacing w:after="120"/><w:jc w:val="center"/>'),
    )
  })

  // left and right in w:jc are the start and the end of a right-to-left line
  it.each([
    [{ bidi: true }, '<w:bidi/>'],
    [{ bidi: true, align: 'left' }, '<w:bidi/><w:jc w:val="right"/>'],
  ])('a paragraph turned right to left in a cell keeps the row (%o)', async (attrs, xml) => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, attrs)
    expect(rowOf(await save())).toBe(ROW.replace('<w:keepNext/>', `<w:keepNext/>${xml}`))
  })

  it.each([
    ['', '<w:pPr><w:bidi/></w:pPr>', true, 'שלום'],
    ['<w:pPr><w:bidi/></w:pPr>', '', false, 'Hello'],
  ])(
    'an empty cell that turns with its first letter leaves the control beside it (%s)',
    async (was, now, bidi, word) => {
      const cell = (pPr: string, runs: string) =>
        `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p w:rsidR="00AA0003">${pPr}${runs}</w:p></w:tc>`
      const row = ROW.replace('<w:tc>', `${cell(was, '')}<w:tc>`)
      const beside = cell('', '<w:r><w:t>Beside</w:t></w:r>')
      const { editor, save } = await open(BODY.replace('</w:tr>', `${beside}</w:tr>${row}`))
      let at = -1
      editor.state.doc.firstChild!.descendants((node, pos) => {
        if (at < 0 && node.isTextblock && !node.childCount) at = pos + 1
      })
      attr(editor, at, { bidi })
      editor.view.dispatch(editor.state.tr.insertText(word, at + 1))
      const typed = /<w:r>(?:(?!<\/w:r>).)*(?:שלום|Hello)<\/w:t><\/w:r>/
      const saved = rowOf(await save())
      expect(saved).toMatch(typed)
      expect(saved.replace(typed, '')).toBe(row.replace(cell(was, ''), cell(now, '')))
    },
  )

  it('a line break replaced by Enter in a cell is saved as two paragraphs', async () => {
    const { editor, textAt, save } = await open(
      TWO_ROWS.replace('<w:t>Notes</w:t>', '<w:t>No</w:t><w:br/><w:t>tes</w:t>'),
    )
    const at = textAt('No') + 2
    editor.commands.deleteRange({ from: at, to: at + 1 })
    editor.commands.setTextSelection(at)
    editor.commands.splitBlock()
    const xml = await save()
    expect(xml).not.toContain('<w:br/>')
    expect(xml).toMatch(/<w:t>No<\/w:t><\/w:r><\/w:p><w:p\b[^>]*>(?:(?!<\/w:p>).)*<w:t[^>]*>tes</)
    expect(xml).toContain('<w:alias w:val="Customer"/>')
    expect(rowOf(xml)).toBe(ROW)
  })

  it('a row moved into a vertical merge keeps every cell', async () => {
    const cell = (text: string, tcPr = '') =>
      `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
    const { editor, save } = await open(
      `<w:tbl><w:tblGrid>${'<w:gridCol w:w="2000"/>'.repeat(3)}</w:tblGrid>` +
        `<w:tr>${cell('A1')}${cell('A2')}${cell('A3')}</w:tr>` +
        `<w:tr>${cell('B1', '<w:vMerge w:val="restart"/>')}${cell('B2')}${cell('B3')}</w:tr>` +
        `<w:tr>${cell('', '<w:vMerge/>')}${cell('C2')}${cell('C3')}</w:tr></w:tbl><w:p/>`,
    )
    const table = editor.state.doc.firstChild!
    const [first, second] = [table.child(0), table.child(1)]
    editor.view.dispatch(
      editor.state.tr.delete(1, 1 + first.nodeSize).insert(1 + second.nodeSize, first),
    )
    const texts = [...(await save()).matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1])
    expect(texts.filter(Boolean).slice(0, 6)).toEqual(['B1', 'B2', 'B3', 'A1', 'A2', 'A3'])
  })

  it('a row edited while another is deleted keeps its control and its bytes', async () => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, { align: 'center' })
    editor.view.dispatch(editor.state.tr.insertText('North ', textAt('Leeds')))
    deleteFirstRow(editor)
    const xml = await save()
    expect(xml).not.toContain('Alice')
    expect(rowOf(xml)).toBe(
      ROW.replace('<w:keepNext/>', '<w:keepNext/><w:jc w:val="center"/>').replace(
        '<w:t>Leeds',
        '<w:t>North Leeds',
      ),
    )
  })

  it('a row written again without its controls refuses the save, also beside a deleted row', async () => {
    const one = await open()
    attr(one.editor, one.textAt('Notes') - 1, DROP)
    await expect(one.save()).rejects.toThrow(t('appDocsCellControlMoved'))
    const two = await open(TWO_ROWS)
    attr(two.editor, two.textAt('Site') - 1, DROP)
    deleteFirstRow(two.editor)
    await expect(two.save()).rejects.toThrow(t('appDocsCellControlMoved'))
  })

  it('the recovery copy of a row that loses its control keeps its text', async () => {
    const { editor, textAt, save } = await open()
    attr(editor, textAt('Notes') - 1, DROP)
    await expect(save()).rejects.toThrow(t('appDocsCellControlMoved'))
    expect(await save(true)).toMatch(/>Alice<.*>Notes</s)
  })

  it.each([
    ['down', BODY, 'Alice', 'Notes'],
    ['up', BODY, 'Notes', 'Alice'],
    [
      'in two controls',
      BODY.replace('<w:sdt>', `${OUTER}<w:sdt>`).replace('</w:sdt>', `</w:sdt>${OUTER_END}`),
      'Alice',
      'Notes',
    ],
  ])(
    'a controlled paragraph moved within its cell keeps its control (%s)',
    async (_, body, moved, past) => {
      const { editor, textAt, save } = await open(body)
      const from = textAt(moved) - 1
      const node = editor.state.doc.nodeAt(from)!
      const tr = editor.state.tr.delete(from, from + node.nodeSize)
      const other = tr.mapping.map(textAt(past) - 1)
      const at = moved === 'Alice' ? other + tr.doc.nodeAt(other)!.nodeSize : other
      editor.view.dispatch(tr.insert(at, node))
      const xml = await save()
      const cell = body.slice(body.indexOf('<w:tc>') + 6, body.indexOf('</w:tc>'))
      const notes = '<w:p><w:r><w:t>Notes</w:t></w:r></w:p>'
      const plain = xml.replace(/<w:tcPr>.*?<\/w:tcPr>/s, '').replace(/ xml:space="preserve"/g, '')
      expect(plain).toContain(`<w:tc>${notes}${cell.replace(notes, '')}</w:tc>`)
    },
  )

  it('Enter in a controlled paragraph moved within its cell writes the control once', async () => {
    const { editor, textAt, save } = await open()
    const node = editor.state.doc.nodeAt(textAt('Alice') - 1)!
    const from = textAt('Alice') - 1
    const tr = editor.state.tr.delete(from, from + node.nodeSize)
    editor.view.dispatch(tr.insert(from + tr.doc.nodeAt(from)!.nodeSize, node))
    editor.commands.setTextSelection(textAt('Alice') + 2)
    editor.commands.splitBlock()
    const xml = await save()
    expect(xml.split('w:val="Customer"')).toHaveLength(2)
    expect(xml).toMatch(/>Notes<.*Customer.*>Al<.*>ice</s)
  })

  it('of every paragraph attribute only the ones written in place leave a row in place', async () => {
    const { editor, textAt } = await open(TWO_ROWS)
    const at = textAt('Site') - 1
    const patched = Object.keys(editor.schema.nodes.docParagraph!.spec.attrs!).filter((name) => {
      const tr = editor.state.tr.setNodeAttribute(at, name, 'other')
      return patchableRows(tr.doc.firstChild!.toJSON() as PmNode)[1] === 1
    })
    const written =
      'align bidi bookmarks borderLines borders contextualSpacing dropCap hiddenBookmarks indentFirstLine indentLeft indentRight keepLines keepNext lineRawTwips lineRule lineSpacing pPrChange pPrRejected pageBreakBefore paraMarkDel paraMarkIns paraUnits sdtShell shadingFill spaceAfter spaceBefore styleId suppressLineNumbers tabStops widowControl'
    const notOfTheParagraph =
      'aiChanged bidiInferred borderReset caretMarks cellBefore cellSource commentEnds commentStarts docxIndex markHidden markLook runsOn sectionBreak shadingClear shadingDisplay'
    expect(patched.sort()).toEqual(`${written} ${notOfTheParagraph}`.split(' ').sort())
    expect(patchableRows(editor.getJSON().content![0] as PmNode)).toEqual([0, 1])
  })

  const NUM = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
  const CHANGE = { id: '5', author: 'Ann', date: '2026-01-01T00:00:00Z', old: { align: null } }
  it.each([
    [{ styleId: 'Heading2' }, '<w:pStyle w:val="Heading2"/><w:keepNext/>'],
    [
      { styleId: 'Heading2', align: 'center' },
      '<w:pStyle w:val="Heading2"/><w:keepNext/><w:jc w:val="center"/>',
    ],
    [
      { dropCap: '{"type":"margin","lines":2}' },
      '<w:keepNext/><w:framePr w:dropCap="margin" w:lines="2" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>',
    ],
    [LIST, `<w:keepNext/>${NUM}`],
    [{ indentRight: 240 }, '<w:keepNext/><w:ind w:right="240"/>'],
    [{ keepNext: null }, ''],
    [{ pageBreakBefore: true }, '<w:keepNext/><w:pageBreakBefore/>'],
    [
      { shadingFill: 'FFFF00' },
      '<w:keepNext/><w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>',
    ],
    [
      { borders: 't' },
      '<w:keepNext/><w:pBdr><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:pBdr>',
    ],
    [
      { align: 'center', pPrChange: JSON.stringify(CHANGE) },
      '<w:keepNext/><w:jc w:val="center"/><w:pPrChange w:id="5" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:pPr></w:pPr></w:pPrChange>',
    ],
  ])('a style, a list and other settings of a cell keep its row (%o)', async (attrs, pPr) => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, attrs, 'numId' in attrs ? 'docListItem' : undefined)
    expect(rowOf(await save())).toBe(
      ROW.replace('<w:pPr><w:keepNext/></w:pPr>', pPr && `<w:pPr>${pPr}</w:pPr>`),
    )
  })

  it('a style set on the second half of an Enter in a cell is saved', async () => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    editor.commands.setTextSelection(textAt('Site') + 2)
    editor.commands.splitBlock()
    attr(editor, textAt('te') - 1, { styleId: 'Heading2' })
    expect(await save()).toMatch(/<w:pStyle w:val="Heading2"\/>(?:(?!<\/w:p>).)*>te</)
  })

  it.each([
    ['after', 1],
    ['before', 0],
  ])('a paragraph pasted into a cell %s its text keeps the control beside it', async (_, side) => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    const site = textAt('Site') - 1
    const at = side ? site + editor.state.doc.nodeAt(site)!.nodeSize : site
    const pasted = { type: 'docParagraph', attrs: { align: 'center' } }
    editor.view.dispatch(
      editor.state.tr.insert(
        at,
        editor.schema.nodeFromJSON({ ...pasted, content: [{ type: 'text', text: 'Pasted' }] }),
      ),
    )
    const [head, tail] = ROW.split('<w:p w:rsidR="00AA0003">')
    const written = rowOf(await save())
    const own =
      /<w:p><w:pPr><w:jc w:val="center"\/><\/w:pPr><w:r>(?:(?!<\/w:p>).)*>Pasted<\/w:t><\/w:r><\/w:p>/
    expect(written).toMatch(own)
    expect(written.replace(own, '')).toBe(ROW)
    expect(written.search(own)).toBe(
      side
        ? `${head}<w:p w:rsidR="00AA0003">${tail}`.length - '</w:tc></w:tr>'.length
        : head!.length,
    )
  })

  const line = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const around = (inner: string, name: string) =>
    `<w:sdt><w:sdtPr><w:alias w:val="${name}"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`

  it.each([
    ['G2', 'G3'],
    ['G1', 'G2'],
    ['G1', 'G3'],
  ])(
    'paragraphs %s to %s of a control over several, moved into a cell, bring their text alone',
    async (first, last) => {
      const group = around(['G1', 'G2', 'G3'].map(line).join(''), 'Group')
      const { editor, textAt, save } = await open(group + line('mid') + BODY)
      // a drag that moves, as ProseMirror does it
      const [from, to] = [textAt(first), textAt(last) + 2]
      const slice = editor.state.doc.slice(from, to)
      const tr = editor.state.tr.delete(from, to)
      const at = tr.mapping.map(textAt('Notes') + 5)
      editor.view.dispatch(tr.replaceRange(at, at, slice))
      const xml = await save()
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      expect(doc.querySelector('parsererror')?.textContent ?? '').toBe('')
      const table = xml.slice(xml.indexOf('<w:tbl>'))
      expect(table).toContain(last)
      expect(table).toContain('w:val="Customer"')
      expect(table).not.toContain('w:val="Group"')
    },
  )

  it('a control that came into a row does not hide one the rebuilt row loses', async () => {
    const { editor, textAt, save } = await open(around(line('Bound'), 'Bound') + BODY)
    const bound = editor.state.doc.firstChild!
    const moved = bound.type.create({ ...bound.attrs, docxIndex: null }, bound.content)
    editor.view.dispatch(editor.state.tr.delete(0, bound.nodeSize))
    editor.view.dispatch(editor.state.tr.insert(textAt('Notes') + 6, moved))
    expect(await save()).toMatch(/w:val="Customer".*w:val="Bound"/s)
    attr(editor, textAt('Notes') - 1, DROP)
    await expect(save()).rejects.toThrow(t('appDocsCellControlMoved'))
  })

  it('a list of a styled cell paragraph is switched off, so that its style brings none back', async () => {
    const { editor, textAt, save } = await open(
      TWO_ROWS.replace('<w:keepNext/>', `<w:pStyle w:val="ListParagraph"/>${NUM}`),
    )
    attr(editor, textAt('Site') - 1, { kind: null, numId: null, ilvl: null }, 'docParagraph')
    expect(rowOf(await save())).toContain('<w:numId w:val="0"/>')
  })

  it('a list in a cell changes its level and is taken off', async () => {
    const { editor, textAt, save } = await open(
      TWO_ROWS.replace('<w:keepNext/>', `<w:keepNext/>${NUM}`),
    )
    attr(editor, textAt('Site') - 1, { ilvl: 1 })
    expect(rowOf(await save())).toContain(NUM.replace('"0"', '"1"'))
    attr(editor, textAt('Site') - 1, { ilvl: 0 }, 'docParagraph')
    expect(rowOf(await save())).toBe(ROW)
  })

  it('a column added by the assistant keeps the controls, and refuses where one would go', async () => {
    const { editor, save } = await open(TWO_ROWS)
    const old = editor.state.doc.firstChild!
    const cell = (text: string) => ({
      type: 'docTableCell',
      content: text
        .split('|')
        .map((line) => ({ type: 'docParagraph', content: [{ type: 'text', text: line }] })),
    })
    const rewrite = (texts: string[]) => {
      const next = {
        type: 'docTable',
        content: texts.map((text) => ({
          type: 'docTableRow',
          content: [cell(text), cell('New')],
        })),
      }
      const table = inheritTableFormatting(old, next, { anchor: true })
      const { doc, tr } = editor.state
      editor.view.dispatch(
        tr.replaceWith(0, doc.firstChild!.nodeSize, editor.schema.nodeFromJSON(table)),
      )
    }
    rewrite(['Alice|Notes', 'Leeds|Site'])
    expect(await save()).toMatch(/w:val="Customer".*>New<.*w:val="City".*>New</s)
    rewrite(['Alice|Notes', 'Leeds and York'])
    await expect(save()).rejects.toThrow(t('appDocsCellControlMoved'))
  })

  it('a control around rows never refuses a rebuilt row', async () => {
    const { editor, textAt, save } = await open(SECTION_BODY)
    attr(editor, textAt('Item') - 1, DROP)
    expect(await save()).toContain('Item')
  })

  it("a row written again has the upper cell's format change in the upper cell only", async () => {
    const change = `<w:tcPrChange w:id="8" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr></w:tcPrChange>`
    const cell = (tcPr: string, text: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/>${tcPr}</w:tcPr><w:p>${text && `<w:r><w:t>${text}</w:t></w:r>`}</w:p></w:tc>`
    const { editor, textAt, save } = await open(
      `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell(`<w:vMerge w:val="restart"/>${change}`, 'Upper')}${cell('', 'One')}</w:tr><w:tr>${cell('<w:vMerge/>', '')}${cell('', 'Two')}</w:tr></w:tbl><w:p/>`,
    )
    attr(editor, textAt('Two') - 1, DROP)
    const xml = await save()
    expect(xml.slice(xml.indexOf('</w:tr>'))).toContain('<w:vMerge/>')
    expect(xml.match(/<w:tcPrChange /g)).toHaveLength(1)
  })
})
