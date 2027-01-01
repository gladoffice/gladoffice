// SPDX-License-Identifier: Apache-2.0
// The look a table style gives a cell goes by the cell's place, after an edit as after opening the
// saved file again (docs/spec/docs-ribbon-ui.md, Table styles).
import { parseDocx, readSections, TABLE_CARDS } from '@gladoffice/docx-engine'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import {
  deleteRow,
  insertRowsOrColumns,
  setCellProps,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import {
  applyTablePreset,
  setTableLookOption,
  updateSelectedTableAttrs,
} from '@gladoffice/docs-core/editor/table-properties'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Command } from '@tiptap/pm/state'
import type { Step } from '@tiptap/pm/transform'
import { deleteColumn } from '@tiptap/pm/tables'
import { expect, it } from 'vitest'
import { withinBatch } from '../src/renderer/ai/agent-steps'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const part = (type: string, fill: string, rest = '', borders = '') =>
  `<w:tblStylePr w:type="${type}">${rest}<w:tcPr>${borders}<w:shd w:val="clear" w:fill="${fill}"/></w:tcPr></w:tblStylePr>`
const margin = (side: string, twips: number) =>
  `<w:tcMar><w:${side} w:w="${twips}" w:type="dxa"/></w:tcMar>`
const styleOf = (id: string, first: string) =>
  `<w:style w:type="table" w:styleId="${id}"><w:name w:val="${id}"/>` +
  part('band1Horz', 'DDDDDD') +
  part('band2Horz', 'EEEEEE', '', margin('left', 300)) +
  part('firstCol', '00AA00') +
  part(
    'lastCol',
    '0000AA',
    '',
    '<w:tcBorders><w:right w:val="single" w:sz="24" w:color="FF0000"/></w:tcBorders>',
  ) +
  part('lastRow', 'AA0000', '<w:rPr><w:b/></w:rPr>') +
  part(
    'firstRow',
    first,
    '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>',
    margin('top', 200),
  ) +
  '</w:style>'
const LINES =
  '<w:tblStylePr w:type="lastCol"><w:tcPr><w:tcBorders><w:right w:val="single" w:sz="24" w:color="FF0000"/></w:tcBorders></w:tcPr></w:tblStylePr>'
const STYLES =
  styleOf('Parts', '4472C4') +
  styleOf('Other', '123456') +
  `<w:style w:type="table" w:styleId="Lines"><w:name w:val="Lines"/>${LINES}</w:style>`

const LOOK =
  '<w:tblLook w:firstRow="1" w:lastRow="1" w:firstColumn="1" w:lastColumn="1" w:noHBand="0"/>'
const cell = (text: string, tcPr = '') =>
  `<w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/>${tcPr}</w:tcPr><w:p>${text && run(text)}</w:p></w:tc>`
const row = (cells: string, trPr = '') => `<w:tr>${trPr}${cells}</w:tr>`
const table = (rows: string[], tblPr = '') =>
  `<w:tbl><w:tblPr><w:tblStyle w:val="Parts"/>${tblPr}<w:tblW w:w="3000" w:type="dxa"/>${LOOK}</w:tblPr>` +
  `<w:tblGrid>${'<w:gridCol w:w="1000"/>'.repeat(3)}</w:tblGrid>${rows.join('')}</w:tbl><w:p>${run('end')}</w:p>`
const plainRow = (r: number, trPr = '') =>
  row([0, 1, 2].map((c) => cell(`r${r}c${c}`)).join(''), trPr)
const PLAIN = [0, 1, 2, 3, 4].map((r) => plainRow(r))
const CNF = '<w:trPr><w:cnfStyle w:val="100000000000" w:firstRow="1"/></w:trPr>'
const NESTED = table([plainRow(8), plainRow(9)]).replace(/<w:p>(?:(?!<w:p>).)*$/, '')

const TABLES: Record<string, string> = {
  plain: table(PLAIN),
  'with cnfStyle in the file': table([plainRow(0, CNF), ...PLAIN.slice(1)]),
  'right to left': table(PLAIN, '<w:bidiVisual/>'),
  'with margins of its own': table([
    row(cell('r0c0', margin('top', 50)) + cell('r0c1', margin('left', 60)) + cell('r0c2')),
    ...PLAIN.slice(1),
  ]),
  'two rows a band': table(PLAIN, '<w:tblStyleRowBandSize w:val="2"/>'),
  'with merged cells': table([
    row(cell('r0c0', '<w:gridSpan w:val="2"/>') + cell('r0c2')),
    row(cell('r1c0') + cell('r1c1') + cell('r1c2', '<w:vMerge w:val="restart"/>')),
    row(cell('r2c0') + cell('r2c1') + cell('', '<w:vMerge/>')),
    plainRow(3),
    plainRow(4),
  ]),
  'with a row that starts later': table([
    PLAIN[0]!,
    row(cell('r1c0') + cell('r1c1'), '<w:trPr><w:gridBefore w:val="1"/></w:trPr>'),
    ...PLAIN.slice(2),
  ]),
  'with a nested table': table([
    ...PLAIN.slice(0, 2),
    row(cell('r2c0') + `<w:tc><w:tcPr/>${NESTED}<w:p/></w:tc>` + cell('r2c2')),
    ...PLAIN.slice(3),
  ]),
}

const LOOKS = [
  'cellMar',
  'styleCellMar',
  'styleFill',
  'styleBorders',
  'styleAlign',
  'bold',
  'color',
  'collapsedBw',
]
/** per table, row by row, the style's look of each cell */
const looksIn = (doc: PmNode) =>
  doc.children
    .filter(({ type }) => type.name === 'docTable')
    .map((one) =>
      one.children.map((r) => r.children.map(({ attrs }) => LOOKS.map((name) => attrs[name]))),
    )
const fillsIn = (doc: PmNode) =>
  doc.firstChild!.children.map((r) => r.children.map(({ attrs }) => attrs.styleFill))

type Edit = (editor: Editor) => unknown
const at =
  (text: string, command: Command): Edit =>
  (editor) => {
    editor.commands.setTextSelection(after(editor, text))
    expect(command(editor.state, editor.view.dispatch)).toBe(true)
  }

const EDITS: Record<string, Edit> = {
  'a row at the top': at('r0c0', insertRowsOrColumns(1, 'above', 600)),
  'two rows in the middle': at('r3c0', insertRowsOrColumns(2, 'above', 600)),
  'a row at the end': at('r4c0', insertRowsOrColumns(1, 'below', 600)),
  'a column at the left': at('r4c0', insertRowsOrColumns(1, 'left', 600)),
  'a column at the right': at('r4c2', insertRowsOrColumns(1, 'right', 600)),
  'the first row deleted': at('r0c0', deleteRow),
  'the last row deleted': at('r4c0', deleteRow),
  'the first column deleted': at('r4c0', deleteColumn),
  'the last column deleted': at('r4c2', deleteColumn),
  'the table split': at('r3c0', splitTableAtSelection()),
  'the table split inside a band': at('r1c0', splitTableAtSelection()),
  'the header row switched off': at('r3c0', setTableLookOption('firstRow', false)),
  'another style': at('r3c0', updateSelectedTableAttrs({ tblStyleId: 'Other' })),
  'a row by the agent': (editor) =>
    executeOps(editor, [{ op: 'insertTableRow', target: { blockIndexes: [0] }, row: 0 }]),
}

async function edited(bodyXml: string, edit: Edit, isDrawn = true) {
  let doc!: PmNode
  const out = await editAndSave({ bodyXml, extraStylesXml: STYLES }, (editor, parsed) => {
    if (isDrawn) editor.storage.listNumbering.styles = parsed.styles
    const before = editor.state.doc
    edit(editor)
    doc = editor.state.doc
    expect(doc.eq(before)).toBe(false)
  })
  return { doc, ...saved(out) }
}

// the save has no grid space between two cells
const UNSAVED = new Set(['a column at the left, with a row that starts later'])

for (const [kind, bodyXml] of Object.entries(TABLES))
  it.each(Object.entries(EDITS).filter(([edit]) => !UNSAVED.has(`${edit}, ${kind}`)))(
    `a table ${kind} looks after %s as it does reopened`,
    async (_, edit) => {
      const { doc, xml, bytes } = await edited(bodyXml, edit)
      const parsed = await parseDocx(bytes)
      const json = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
      expect(looksIn(doc)).toEqual(looksIn(doc.type.schema.nodeFromJSON(json)))
      // the save knows nothing of it
      expect(xml).toBe((await edited(bodyXml, edit, false)).xml)
    },
  )

it('a new row beside the header saves no margin of the style, and the cells their own', async () => {
  const above = EDITS['a row at the top']!
  expect((await edited(TABLES.plain!, above)).xml).not.toContain('w:tcMar')
  const { doc, xml } = await edited(TABLES['with margins of its own']!, above)
  const margins = doc.firstChild!.children.slice(0, 2).map((r) => r.firstChild!.attrs.cellMar)
  expect(margins).toEqual([{ top: 50 }, { top: 50 }])
  // the new row takes them over from the row beside it, as Word does
  expect(xml.match(/<w:tcMar>/g)).toHaveLength(4)
})

it('margins set by hand stay when the style gives none any more, also where they equal its own', async () => {
  const own = { top: 200, left: 60, right: 0, bottom: 0 }
  const { doc } = await edited(TABLES.plain!, (editor) => {
    const header = () => editor.state.doc.firstChild!.firstChild!.firstChild!.attrs
    own.top = header().cellMar.top
    expect(own.top).toBeGreaterThan(0)
    at('r0c0', setCellProps({ cellMar: own }))(editor)
    EDITS['the header row switched off']!(editor)
  })
  expect(doc.firstChild!.firstChild!.firstChild!.attrs.cellMar).toEqual(own)
})

it('both tables of a split table keep their own rows per band', async () => {
  const { xml } = await edited(TABLES['two rows a band']!, EDITS['the table split']!)
  expect(xml.match(/<w:tblStyleRowBandSize w:val="2"\/>/g)).toHaveLength(2)
})

/** `act` in an editor over the plain table, as the app has it */
const inEditor = (act: (editor: Editor, steps: () => number) => void, bodyXml = TABLES.plain!) =>
  editAndSave({ bodyXml, extraStylesXml: STYLES }, (editor, parsed) => {
    editor.storage.listNumbering.styles = parsed.styles
    let count = 0
    editor.on('transaction', ({ transaction }) => (count += transaction.steps.length))
    act(editor, () => count)
  })

it('one Undo takes back a new row and the looks that moved with it, one Redo brings both again', () =>
  inEditor((editor) => {
    const opened = editor.state.doc
    EDITS['a row at the top']!(editor)
    const edited = editor.state.doc
    expect(
      fillsIn(edited)
        .slice(0, 2)
        .map((r) => r[1]),
    ).toEqual(['4472C4', 'DDDDDD'])
    editor.commands.undo()
    expect(editor.state.doc.eq(opened)).toBe(true)
    editor.commands.redo()
    expect(editor.state.doc.eq(edited)).toBe(true)
  }))

it('typing in a styled table, and a new row in a plain one, change no look', async () => {
  await inEditor((editor, steps) => {
    editor.commands.setTextSelection(after(editor, 'r1c1'))
    editor.view.dispatch(editor.state.tr.insertText('x'))
    expect(steps()).toBe(1)
  })
  const plain = TABLES.plain!.replace('<w:tblStyle w:val="Parts"/>', '')
  const stepsIn = async (isDrawn: boolean) => {
    let n = 0
    await inEditor((editor, steps) => {
      if (!isDrawn) editor.storage.listNumbering.styles = undefined
      EDITS['a row at the top']!(editor)
      n = steps()
    }, plain)
    return n
  }
  expect(await stepsIn(true)).toBe(await stepsIn(false))
})

it('with Track Changes on, the looks are no change of their own', () =>
  inEditor((editor) => {
    editor.storage.trackChanges.enabled = true
    EDITS['the first row deleted']!(editor)
    const rows = () => editor.state.doc.firstChild!.children
    expect(rows().map(({ attrs }) => attrs.rowRevision?.kind)).toEqual(['del', ...Array(4)])
    expect(
      rows().some(
        ({ attrs, children }) => attrs.prChange || children.some((c) => c.attrs.prChange),
      ),
    ).toBe(false)
    acceptAllRevisions(editor)
    expect(fillsIn(editor.state.doc).map((r) => r[1])).toEqual([
      '4472C4',
      'DDDDDD',
      'EEEEEE',
      'AA0000',
    ])
  }))

it('with Track Changes on, Reject All puts a split table back whole', async () => {
  const { xml } = saved(
    await inEditor((editor) => {
      editor.storage.trackChanges.enabled = true
      EDITS['the table split']!(editor)
      rejectAllRevisions(editor)
      expect(editor.state.doc.textContent).toContain('r4c2')
    }),
  )
  expect(xml.match(/<w:tr>/g)).toHaveLength(5)
})

it('Backspace over text and the first cell of a table leaves a whole table', () =>
  inEditor(
    (editor) => {
      editor.commands.setTextSelection({ from: after(editor, 'be'), to: after(editor, 'r0c1', 2) })
      editor.commands.deleteSelection()
      expect(editor.state.doc.textContent).toContain('r4c2')
    },
    `<w:p>${run('before')}</w:p>${TABLES.plain}`,
  ))

it('each table of a batch has a step of its own, within what the agent may edit', () =>
  inEditor((editor) => {
    const steps: Step[] = []
    editor.on('transaction', ({ transaction, appendedTransactions }) =>
      [transaction, ...appendedTransactions].forEach((tr) => steps.push(...tr.steps)),
    )
    const ranges: { from: number; to: number }[] = []
    editor.state.doc.forEach((node, from) => {
      if (node.type.name === 'docTable') ranges.push({ from, to: from + node.nodeSize })
    })
    const look = { firstRow: false }
    executeOps(
      editor,
      [0, 2].map((block) => ({ op: 'setTableStyle', target: { blockIndexes: [block] }, look })),
    )
    expect(withinBatch(steps, ranges)).toBe(true)
  }, TABLES.plain! + TABLES.plain!))

it('a preset takes the room of the old lines with them', () =>
  inEditor(
    (editor) => {
      at('r1c1', applyTablePreset(TABLE_CARDS.grid))(editor)
      const insets = editor.state.doc.firstChild!.child(1).children.map((c) => c.attrs.collapsedBw)
      expect(insets).toEqual(Array(3).fill({ l: 1, r: 1 }))
    },
    TABLES.plain!.replace('Parts', 'Lines'),
  ))

/** the fill a file's reader and the editor give the first column, row by row */
const firstFills = (doc: PmNode) => fillsIn(doc).map(([fill]) => fill)
const PRESET = 'GladBlueBanded'

it('a preset follows the Table Style Options and new rows, also in the saved file', async () => {
  const [head, band] = ['BDD7EE', 'DDEBF7']
  const shown: unknown[] = []
  const { xml, bytes, doc } = await edited(TABLES.plain!, (editor) => {
    const edits = [
      at('r1c1', applyTablePreset(TABLE_CARDS.blueBanded)),
      at('r1c1', setTableLookOption('bandedRows', false)),
      at('r1c1', setTableLookOption('bandedRows', true)),
      at('r1c1', insertRowsOrColumns(1, 'below', 600)),
      at('r1c1', setTableLookOption('firstRow', false)),
    ]
    for (const edit of edits) {
      edit(editor)
      shown.push(firstFills(editor.state.doc))
    }
  })
  expect(shown).toEqual([
    [head, band, null, band, null],
    [head, null, null, null, null],
    [head, band, null, band, null],
    [head, band, null, band, null, band],
    [band, null, band, null, band, null],
  ])
  expect(xml).toContain(`<w:tblStyle w:val="${PRESET}"/>`)
  expect(xml).not.toMatch(/<w:tcPr>(?:(?!<\/w:tcPr>).)*<w:shd/)
  const parsed = await parseDocx(bytes)
  const json = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
  const again = doc.type.schema.nodeFromJSON(json)
  expect(looksIn(again)).toEqual(looksIn(doc))
  expect(again.firstChild!.attrs.tblLook).toMatchObject({ firstRow: false, bandedRows: true })
  expect(parsed.styles.get(PRESET)).toMatchObject({ name: 'GladOffice Blue Banded', type: 'table' })
})

it("the agent's setTableStyle gives a table a card as the gallery does", async () => {
  const byGallery = await edited(TABLES.plain!, (editor) =>
    at('r1c1', applyTablePreset(TABLE_CARDS.blueBanded))(editor),
  )
  for (const styleId of [PRESET, 'gladoffice blue banded']) {
    const byAgent = await edited(TABLES.plain!, (editor) => {
      const op = { op: 'setTableStyle', target: { nodeType: 'table' }, styleId }
      const done = executeOps(editor, [op])
      expect(done.ok, done.error).toBe(true)
    })
    expect(byAgent.doc.toJSON()).toEqual(byGallery.doc.toJSON())
    expect(byAgent.xml).toBe(byGallery.xml)
    expect((await parseDocx(byAgent.bytes)).styles.get(PRESET)?.type).toBe('table')
  }
})

it("a style of the file with a preset's id stays as it is", async () => {
  const own = styleOf(PRESET, '123456').replace(`w:val="${PRESET}"`, 'w:val="Mine"')
  const { bytes } = await editAndSave(
    { bodyXml: TABLES.plain!, extraStylesXml: STYLES + own },
    (editor, parsed) => {
      editor.storage.listNumbering.styles = parsed.styles
      at('r1c1', applyTablePreset(TABLE_CARDS.blueBanded))(editor)
      expect(fillsIn(editor.state.doc)[0]![1]).toBe('123456')
    },
  ).then(saved)
  const { styles } = await parseDocx(bytes)
  expect(styles.get(PRESET)).toMatchObject({ name: 'Mine' })
  expect([...styles.values()].filter(({ name }) => name.startsWith('GladOffice'))).toEqual([])
})
