// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: what belongs to the cells of a block
// follows them on the screen, in the save and back again with Undo. The moves are Univer's
// own commands through the App's journal listeners.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import {
  applyStructuralOps,
  shiftChartReferences,
  shiftDefinedNames,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { moveCells } from '@gladoffice/xlsx-gateway/glad/move-cells'
import { recordHyperlinkEdit, toSaveStructuralOps } from '../src/renderer/edit-journal'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api/save-schema'
import { applyWorkbookNotes, collectNoteStates } from '../src/renderer/univer-sync'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let f: ReturnType<typeof ribbonOpsFixture>
beforeEach(() => {
  f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsNotePlugin))
})
afterEach(() => f.dispose())

const area = (a1: string) => {
  const { startRow, endRow, startColumn, endColumn } = f.sheet().getRange(a1).getRange()
  return { startRow, endRow, startColumn, endColumn }
}
const command = async (id: string, params: object = {}) => {
  const at = { unitId: f.workbook.getId(), subUnitId: 'data' }
  await f.runtime.univerAPI.executeCommand(id, { ...at, ...params })
  await settle()
}
const move = (from: string, to: string) =>
  command('sheet.command.move-range', { fromRange: area(from), toRange: area(to) })
const undo = () => command('univer.command.undo')

describe('links and chart ranges of a moved block', () => {
  const chart = (id: string, valuesRef: string, categoriesRef: string) =>
    ({
      id,
      sheetId: 'data',
      kind: 'chart',
      anchor: { fromRow: 20, toRow: 30, fromColumn: 1, toColumn: 5 },
      chartPath: `xl/charts/${id}.xml`,
      chart: { chartTypes: ['barChart'], series: [{ valuesRef, categoriesRef }] },
    }) as unknown as LazyWorkbookState['file']['visuals'][number]
  beforeEach(() => {
    f.state.file.visuals.push(
      chart('inside', "'Data'!$B$2:$B$3", 'Data!A2:A3'),
      chart('partly', "'Data'!$B$2:$B$5", "'Total'!$A$2:$A$3"),
      chart('covered', 'Data!$B$8:$B$9', 'Data!$A$8:$A$9'),
    )
    f.state.hyperlinkTargets.set(
      'data',
      new Map([
        ['1:0', 'https://moves.test'],
        ['7:0', 'https://covered.test'],
        ['4:4', 'https://stays.test'],
      ]),
    )
    recordHyperlinkEdit(f.state.editJournal, 'data', 2, 1, 'https://typed.test')
  })
  const refs = () =>
    f.state.file.visuals.map(({ chart }) => [
      chart!.series[0]!.valuesRef,
      chart!.series[0]!.categoriesRef,
    ])
  const links = () => Object.fromEntries(f.state.hyperlinkTargets.get('data')!)
  const typed = () => Object.fromEntries(f.state.editJournal.hyperlinks.get('data')!)

  it('follow it on the screen and come back with Undo', async () => {
    const before = [refs(), links(), typed()]
    await move('A1:B3', 'C7:D9')
    expect(refs()).toEqual([
      ["'Data'!$D$8:$D$9", 'Data!C8:C9'],
      ["'Data'!$B$2:$B$5", "'Total'!$A$2:$A$3"],
      ['Data!$B$8:$B$9', 'Data!$A$8:$A$9'],
    ])
    expect(links()).toEqual({
      '7:2': 'https://moves.test',
      '7:0': 'https://covered.test',
      '4:4': 'https://stays.test',
    })
    expect(typed()).toEqual({ '8:3': 'https://typed.test' })
    await undo()
    expect([refs(), links(), typed()]).toEqual(before)
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })

  it('Undo brings back what the block covered, and leaves the chart that reads it alone', async () => {
    const before = [refs(), links(), typed()]
    await move('A1:B3', 'A7:B9')
    expect(links()).toEqual({ '7:0': 'https://moves.test', '4:4': 'https://stays.test' })
    await undo()
    expect([refs(), links(), typed()]).toEqual(before)
  })

  it('Undo of a deleted row and then of the move brings back both charts and the covered links', async () => {
    recordHyperlinkEdit(f.state.editJournal, 'data', 8, 1, 'https://typed-covered.test')
    const before = [refs(), links(), typed()]
    await move('A1:B3', 'A7:B9')
    f.sheet().deleteRows(10, 1)
    await settle()
    await undo()
    await undo()
    expect([refs(), links(), typed()]).toEqual(before)
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })

  it('moved back by hand: the covered link stays gone, as the block took its place', async () => {
    await move('A1:B3', 'A7:B9')
    await move('A7:B9', 'A1:B3')
    expect(links()).toEqual({ '1:0': 'https://moves.test', '4:4': 'https://stays.test' })
    expect(toSaveStructuralOps(f.state.editJournal)).toHaveLength(2)
  })

  it('are saved as one move, in order with the inserted rows', async () => {
    f.sheet().insertRowsBefore(0, 1)
    await settle()
    await move('A2:B4', 'A8:B10')
    const structuralOps = toSaveStructuralOps(f.state.editJournal)
    expect(structuralOps).toEqual([
      { sheetId: 'data', kind: 'insert-rows', index: 0, count: 1 },
      { sheetId: 'data', kind: 'move-range', from: area('A2:B4'), to: area('A8:B10') },
    ])
    const { structuralOps: schema } = workbookSaveRequestSchema.shape
    expect(schema.parse(structuralOps)).toEqual(structuralOps)
  })
})

describe('links of moved rows and columns', () => {
  const file = () => Object.fromEntries(f.state.hyperlinkTargets.get('data')!)
  const typed = () => Object.fromEntries(f.state.editJournal.hyperlinks.get('data')!)
  const total = () => Object.fromEntries(f.state.hyperlinkTargets.get('total')!)
  beforeEach(() => {
    const links = [
      ['1:0', 'https://moves.test'],
      ['4:4', '#Data!C6'],
    ] as const
    f.state.hyperlinkTargets.set('data', new Map(links))
    f.state.hyperlinkTargets.set('total', new Map([['0:0', '#Data!B5:C6']]))
    recordHyperlinkEdit(f.state.editJournal, 'data', 3, 1, '#Data!A2')
  })

  it('stand with their cells and open the cells they opened, also from another sheet', async () => {
    const before = [file(), typed(), total()]
    f.sheet().insertRowsBefore(1, 2)
    await settle()
    expect(file()).toEqual({ '3:0': 'https://moves.test', '6:4': '#Data!C8' })
    expect(typed()).toEqual({ '5:1': '#Data!A4' })
    expect(total()).toEqual({ '0:0': '#Data!B7:C8' })
    await undo()
    expect([file(), typed(), total()]).toEqual(before)
    f.sheet().insertColumnsBefore(0, 1)
    await settle()
    expect(file()).toEqual({ '1:1': 'https://moves.test', '4:5': '#Data!D6' })
  })

  it('go with a deleted row and come back with Undo, their own place too', async () => {
    const before = [file(), typed(), total()]
    f.sheet().deleteRows(1, 1)
    await settle()
    expect(file()).toEqual({ '3:4': '#Data!C5' })
    // the cell a link opened is gone: Excel leaves the link as it is
    expect(typed()).toEqual({ '2:1': '#Data!A2' })
    await undo()
    expect([file(), typed(), total()]).toEqual(before)
  })

  it('open the cells of a moved block where it went', async () => {
    await move('C5:C6', 'F9:F10')
    expect(file()['4:4']).toBe('#Data!F10')
  })
})

describe('a moved block in the file', () => {
  const block = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }
  const ops = [
    { kind: 'insert-rows', index: 0, count: 1 },
    {
      kind: 'move-range',
      from: { ...block, startRow: 1, endRow: 3 },
      to: { ...block, startRow: 7, endRow: 9 },
    },
  ] as const

  const saved = (xml: string) => {
    const sheets = new Map([['Data', applyStructuralOps(xml, [ops[0]], 'Data')]])
    moveCells(sheets, 'Data', ops[1])
    return sheets.get('Data')?.replace('<dimension ref="A1"/>', '')
  }

  it('takes its links along, over the links that were there', () => {
    const sheet = (links: string) =>
      `<worksheet><sheetData/><hyperlinks>${links}</hyperlinks></worksheet>`
    expect(
      saved(
        sheet(
          '<hyperlink ref="A2" r:id="rId1" tooltip="Tip"/><hyperlink ref="B8" r:id="rId2"/>' +
            '<hyperlink ref="E5" r:id="rId3"/>',
        ),
      ),
    ).toBe(
      sheet('<hyperlink ref="A9" r:id="rId1" tooltip="Tip"/><hyperlink ref="E6" r:id="rId3"/>'),
    )
    expect(saved(sheet('<hyperlink ref="B8" r:id="rId2"/>'))).toBe(
      '<worksheet><sheetData/></worksheet>',
    )
  })

  it('takes along the chart ranges and names wholly inside it', () => {
    const chart = (refs: string[]) =>
      `<c:chart>${refs.map((ref) => `<c:f>${ref}</c:f>`).join('')}</c:chart>`
    expect(
      shiftChartReferences(
        chart(['Data!$B$1', "'Data'!$B$2:$B$3", 'Data!$B$2:$B$9', 'Total!A2', 'Data!B:B']),
        'Data',
        ops,
      ),
    ).toBe(chart(['Data!$B$8', "'Data'!$B$9:$B$10", 'Data!$B$3:$B$10', 'Total!A2', 'Data!B:B']))
    const names = (costs: string, print: string) =>
      `<workbook><definedNames><definedName name="Costs">${costs}</definedName>` +
      `<definedName name="_xlnm.Print_Area" localSheetId="0">${print}</definedName></definedNames></workbook>`
    // the print area stays where Page Layout shows it
    expect(shiftDefinedNames(names('Data!$A$1', 'Data!$A$1:$B$2'), 'Data', ops)).toBe(
      names('Data!$A$8', 'Data!$A$2:$B$3'),
    )
  })
})

describe('notes of a moved block', () => {
  beforeEach(() => {
    const comments = [
      { row: 1, column: 1, author: 'Ann', text: 'check this one' },
      { row: 7, column: 1, author: 'Ben', text: 'in the way' },
    ]
    for (const sheet of f.state.file.sheets)
      Object.assign(sheet, { comments: sheet.id === 'data' ? comments : [] })
    applyWorkbookNotes(f.runtime, f.state.file)
  })
  const notes = () =>
    collectNoteStates(f.runtime, f.state)[0]?.notes.map((note) => [
      note.row,
      note.column,
      note.author,
      note.text,
    ])

  const edited = () => f.state.editJournal.noteDirty.add('data')

  it("are the file's own where they moved, over the notes that were there, and back with Undo", async () => {
    await move('A1:B3', 'A7:B9')
    expect(notes()).toBeUndefined()
    await undo()
    expect(notes()).toBeUndefined()
    await move('A1:B3', 'A7:B9')
    edited()
    expect(notes()).toEqual([[7, 1, 'Ann', 'check this one']])
    await undo()
    expect(notes()).toHaveLength(2)
    expect(notes()).toContainEqual([1, 1, 'Ann', 'check this one'])
    expect(notes()).toContainEqual([7, 1, 'Ben', 'in the way'])
  })

  it('a replacement note on a copied sheet gets a new box in the editor', async () => {
    await f.runOps([{ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }])
    const sheetId = f.workbook.getSheetByName('Copy')!.getSheetId()
    const set = (address: string, text: string | null) =>
      f.runOps([{ op: 'set_note', sheetId, address, text }])
    await set('B2', null)
    await set('B2', 'replacement')
    await set('B8', 'edited')
    const notes = collectNoteStates(f.runtime, f.state).find((s) => s.sheetId === sheetId)!.notes
    expect(notes.find((n) => n.row === 1)!.picture).toBeNull()
    expect(notes.find((n) => n.row === 7)!.picture).toBeUndefined()
  })

  it('of a copied sheet stay the note of their thread, moved and edited before the save', async () => {
    const thread = { row: 1, column: 1, author: 'tc={AA}', text: 'first' }
    for (const sheet of f.state.file.sheets)
      Object.assign(sheet, { comments: sheet.id === 'total' ? [thread] : [] })
    applyWorkbookNotes(f.runtime, f.state.file)
    await f.runOps([{ op: 'duplicate_sheet', sheetId: 'total', name: 'Copy' }])
    const sheetId = f.workbook.getSheetByName('Copy')!.getSheetId()
    await command('sheet.command.move-range', {
      subUnitId: sheetId,
      fromRange: area('B2'),
      toRange: area('C9'),
    })
    await f.runOps([{ op: 'set_note', sheetId, address: 'C9', text: 'first, edited' }])
    expect(notes()).toContainEqual([8, 2, 'tc={AA}', 'first, edited'])
  })

  it('are saved with the row a sort or an inserted row gave them', async () => {
    await command('sheet.command.reorder-range', {
      range: area('A1:B3'),
      order: { 0: 1, 1: 0, 2: 2 },
    })
    expect(notes()).toBeUndefined()
    edited()
    expect(notes()).toContainEqual([0, 1, 'Ann', 'check this one'])
    f.sheet().insertRowsBefore(0, 2)
    await settle()
    expect(notes()).toContainEqual([2, 1, 'Ann', 'check this one'])
    expect(notes()).toContainEqual([9, 1, 'Ben', 'in the way'])
  })
})
