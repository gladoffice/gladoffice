// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, One undo step: whatever an edit changes, in the grid, in what
// the save writes and in what the editor keeps beside them, one Undo takes back and one Redo
// brings again. Each edit goes the person's own way and is judged by the file that Save writes.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CommandType,
  ICommandService,
  IUndoRedoService,
  sequenceExecute,
  type IStyleData,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { getMoveRangeCommandMutations } from '@univerjs/sheets'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { SET_ZOOM_OPERATION } from '../src/renderer/app-constants'
import { namesProtection } from '../src/renderer/app/names-protection'
import { installClipboardAnchorTile } from '../src/renderer/clipboard-anchor-tile'
import { handleApplyHeaderFooter } from '../src/renderer/page-layout-actions'
import { journalSize, recordPageSetup, toSaveEdits } from '../src/renderer/edit-journal'
import { COLOR_SCHEMES } from '../src/renderer/themes'
import { replaceRangeStyles } from '../src/renderer/style-replay-undo'
import { beginUndoBatch, inOneStep } from '../src/renderer/undo-batch'
import { applyFilterCriteria } from '../src/renderer/univer-sync/filters'
import { applyRowProperties } from '../src/renderer/univer-sync/row-properties'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
type Grid = Awaited<ReturnType<typeof editWorkbook>>
let f: Grid
afterEach(() => f.dispose())

const SHEET = 'xl/worksheets/sheet1.xml'
const OFFICE = COLOR_SCHEMES.find(({ id }) => id === 'office')!.values
const SLOTS = 'lt1 dk1 lt2 dk2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'
const THEME =
  '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office">' +
  SLOTS.split(' ')
    .map((slot, at) => `<a:${slot}><a:srgbClr val="${OFFICE[at]!.slice(1)}"/></a:${slot}>`)
    .join('') +
  '</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>'

/** the made workbook with parts of it written anew */
const rewritten = (bytes: Uint8Array, edit: Record<string, (xml: string) => string>) => {
  const files = unzipSync(bytes)
  for (const [name, change] of Object.entries(edit))
    files[name] = strToU8(change(files[name] ? strFromU8(files[name]) : ''))
  return zipSync(files)
}
const BREAKS =
  '<rowBreaks count="1" manualBreakCount="1"><brk id="6" max="16383" man="1"/></rowBreaks>'
const themed = () =>
  rewritten(madeWorkbook(BREAKS), {
    'xl/theme/theme1.xml': () => THEME,
    'xl/_rels/workbook.xml.rels': (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>',
      ),
    '[Content_Types].xml': (xml) =>
      xml.replace(
        '</Types>',
        '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>',
      ),
    // as Excel writes them: a width and a height it calculated, a height somebody set, a hidden
    // row and a hidden column
    [SHEET]: (xml) =>
      xml
        .replace(
          '<sheetData>',
          '<cols><col min="2" max="2" width="12.7109375"/><col min="4" max="4" width="9" hidden="1" customWidth="1"/></cols><sheetData>',
        )
        .replace('<row r="2">', '<row r="2" ht="21.6">')
        .replace('<row r="4">', '<row r="4" ht="40.5" customHeight="1">')
        .replace('<row r="8">', '<row r="8" hidden="1">'),
  })

const steps = () => {
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
    _undoStacks: Map<string, unknown[]>
  }
  return history._undoStacks.get(f.workbook.getId())?.length ?? 0
}
/** the saved parts, without the default format and cells with nothing in them spelled out */
const file = async () => {
  const { parts } = await f.saved()
  parts[SHEET] = parts[SHEET]!.replaceAll(' s="0"', '').replace(
    /<dimension [^>]*>|<c r="[A-Z]+\d+"\/>/g,
    '',
  )
  return parts
}
const undo = () => f.command('univer.command.undo')
const redo = () => f.command('univer.command.redo')

describe('one Undo takes the edit back and no other, one Redo brings it again', () => {
  beforeEach(async () => {
    f = await editWorkbook(client, themed(), 0, { rows: true })
    const api = FUniver.newAPI(f.runtime.univer)
    f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
    // what the reading of a file puts beside the grid
    f.state.sheetPageBreaks.set('data', { rowBreaks: [6], colBreaks: [] })
    f.state.sheetProtectedRanges.set('data', [])
    f.state.file.themeColors = [...OFFICE]
    f.state.file.themeFonts = { major: 'Calibri Light', minor: 'Calibri' }
    f.state.file.styles = []
  })
  const protection = () =>
    namesProtection({
      univerRef: f.refs.univerRef,
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      setMessage: () => {},
      setPendingEdits: f.ribbon.setPendingEdits,
    } as never)

  const rows = (startRow: number, endRow: number) => ({
    startRow,
    endRow,
    startColumn: 0,
    endColumn: 25,
  })
  const EDITS: Record<string, () => unknown> = {
    'Format Cells › Protection: not locked': () => f.run('cellprot:locked-off'),
    'Format Cells › Protection: hidden': () => f.run('cellprot:locked-on:hidden-on'),
    'Print Titles': () => f.run('page-layout:print-titles:first-row'),
    'Breaks › Insert': () => f.run('page-layout:breaks:insert'),
    'Breaks › Reset': () => f.run('page-layout:breaks:reset'),
    Themes: () => f.run('page-layout:theme:ember'),
    'Theme Colors': () => f.run('page-layout:theme-colors:ember'),
    'Theme Fonts': () => f.run('page-layout:theme-fonts:georgia'),
    'Protect Workbook': () => f.run('workbook-protect'),
    'Allow Edit Ranges': () =>
      protection().applyProtectedRanges([{ name: 'Input', sqref: 'B2:B4' }]),
    'Header & Footer': () =>
      handleApplyHeaderFooter(f.pageLayout, { header: { center: 'Draft' }, footer: null }),
    'Insert PivotTable': () =>
      f.runOps([
        {
          op: 'add_pivot',
          sheetId: 'data',
          sourceRange: 'A1:D5',
          targetCell: 'H1',
          rowFields: ['10'],
          values: [{ field: '11', agg: 'sum' }],
        },
      ]),
    'Row Height': () => f.run('row-height:30'),
    'Column Width': () => f.run('col-width:20'),
    'Row Height 0, which hides': () => f.run('row-height:0'),
    'AutoFit Row Height': () =>
      f.command('sheet.command.set-row-is-auto-height', { ranges: [rows(1, 4)] }),
    // row 8 and column D are hidden already, the lines beside them are not
    'Unhide Rows': () =>
      f.runOps([{ op: 'set_rows_hidden', sheetId: 'data', row: 7, count: 3, hidden: false }]),
    'Unhide Columns': () =>
      f.runOps([{ op: 'set_cols_hidden', sheetId: 'data', column: 'C', count: 3, hidden: false }]),
    'Hide Rows': () =>
      f.runOps([{ op: 'set_rows_hidden', sheetId: 'data', row: 8, count: 2, hidden: true }]),
    'Hide Columns': () =>
      f.runOps([{ op: 'set_cols_hidden', sheetId: 'data', column: 'D', count: 2, hidden: true }]),
    'a run that sizes lines before and after it inserts and hides some': () =>
      f.runOps([
        { op: 'set_row_height', sheetId: 'data', row: 2, count: 1, heightPoints: 30 },
        { op: 'set_col_width', sheetId: 'data', column: 'B', count: 1, widthPx: 150 },
        { op: 'insert_rows', sheetId: 'data', row: 2, count: 1 },
        { op: 'set_row_height', sheetId: 'data', row: 5, count: 1, heightPoints: 50 },
        { op: 'set_cols_hidden', sheetId: 'data', column: 'C', count: 1, hidden: true },
      ]),
    // the ones that already are a step, so that they stay one
    'Protect Sheet': () => f.run('sheet-protect'),
    Orientation: () => f.run('page-layout:orientation:landscape'),
    'Freeze Panes': () =>
      f.runOps([{ op: 'set_freeze', sheetId: 'data', rows: 2, columns: 1 }] as never),
    'Tab Color': () => f.runOps([{ op: 'set_tab_color', sheetId: 'data', color: '#FF0000' }]),
    Link: () =>
      f.runOps([
        { op: 'set_hyperlink', sheetId: 'data', address: 'C3', target: 'https://example.com' },
      ]),
    'Number Format': () =>
      f.runOps([
        { op: 'format_range', sheetId: 'data', range: 'B2:B4', format: { numberFormat: '0.00' } },
      ]),
    'Data Validation': () =>
      f.runOps([
        {
          op: 'set_data_validation',
          sheetId: 'data',
          range: 'B2:B4',
          validation: { kind: 'numberBetween', min: 0, max: 100 },
        },
      ]),
    'Define Name': () =>
      f.runOps([{ op: 'add_defined_name', name: 'Prices', ref: 'Data!$A$1:$A$3' }]),
    'New Sheet': () => f.runOps([{ op: 'add_sheet', name: 'Extra' }]),
    'Rename Sheet': () => f.runOps([{ op: 'rename_sheet', sheetId: 'data', name: 'Sales' }]),
  }
  /** what the editor shows of it, which the file does not tell */
  const shown = () => ({
    heights: Array.from({ length: 12 }, (_, row) => f.worksheet.getSheet().getRowHeight(row)),
    widths: Array.from({ length: 5 }, (_, at) => f.worksheet.getSheet().getColumnWidth(at)),
    hiddenRows: f.worksheet.getSheet().getHiddenRows(0, 11),
    hiddenColumns: f.worksheet.getSheet().getHiddenCols(0, 11),
    theme: [f.state.file.themeColors, f.state.file.themeFonts],
    allowed: f.state.sheetProtectedRanges.get('data'),
  })
  const look = async () => {
    expect(f.pending.count, 'unsaved edits').toBe(journalSize(f.state.editJournal))
    const parts = await file()
    return { shown: structuredClone(shown()), parts }
  }

  // every look is a Save, so each row is also: edit, save, Undo, save
  it.each(Object.entries(EDITS))('%s', async (_name, edit) => {
    f.worksheet.getRange('A9').setValue(999)
    f.select('B2:C3')
    await settle()
    const before = await look()
    const at = steps()
    // a theme draws the visible cells again from the file
    vi.stubGlobal('window', { desktopApi: { readWorkbookRange: () => new Promise(() => {}) } })
    await edit()
    await settle()
    const made = steps() - at
    const after = await look()
    expect(after, 'the edit reaches the file').not.toEqual(before)
    await undo()
    expect(f.worksheet.getRange('A9').getValue(), 'the edit before it stays').toBe(999)
    expect(await look(), 'after Undo').toEqual(before)
    expect(made).toBe(1)
    await redo()
    expect(await look(), 'after Redo').toEqual(after)
    await undo()
    expect(await look(), 'after Undo again').toEqual(before)
  })

  it.each([
    ['a value', { op: 'set_cell', sheetId: 'data', address: 'B2', value: 42 }],
    ['formatting', { op: 'format_range', sheetId: 'data', range: 'B2', format: { bold: true } }],
  ] as const)("Undo of %s keeps the file's theme colour", async (_, edit) => {
    // The grid holds the colour resolved from the theme. Only the file has the reference.
    f.worksheet
      .getSheet()
      .getCellMatrix()
      .setValue(1, 1, { v: 21, s: { cl: { rgb: '#4472C4' } } })
    const edits = () => toSaveEdits(f.state.editJournal)
    await f.runOps([edit])
    const after = edits()
    expect(after).toHaveLength(1)
    await undo()
    expect(edits()).toEqual([])
    await redo()
    expect(edits()).toEqual(after)
    await f.runOps([{ op: 'set_cell', sheetId: 'data', address: 'B2', value: 17 }])
    await undo()
    await undo()
    expect(edits()).toEqual([])
  })

  it("Undo of the later edits of a cell keeps the file's theme colour, and what the first set", async () => {
    f.worksheet
      .getSheet()
      .getCellMatrix()
      .setValue(1, 1, { v: 21, s: { cl: { rgb: '#4472C4' } } })
    const at = { sheetId: 'data', address: 'B2' } as const
    const edits = [
      { op: 'set_cell', ...at, value: 42 },
      { op: 'set_cell', ...at, value: 17 },
      { op: 'format_range', sheetId: 'data', range: 'B2', format: { bold: true } },
      { op: 'format_range', sheetId: 'data', range: 'B2', format: { italic: true } },
      { op: 'set_cell', ...at, value: 5 },
    ] as const
    const saved = () => toSaveEdits(f.state.editJournal)
    const states = [saved()]
    for (const edit of edits) {
      await f.runOps([edit])
      states.push(saved())
    }
    expect(states[1]).toHaveLength(1)
    for (const state of states.slice(0, -1).reverse()) {
      await undo()
      expect(saved()).toEqual(state)
    }
    for (const state of states.slice(1)) {
      await redo()
      expect(saved()).toEqual(state)
    }
  })

  it('of two sizes for the same lines Undo takes back the later one only', async () => {
    f.select('B2:C3')
    const opened = await look()
    await f.run('row-height:30')
    await f.run('col-width:20')
    const first = await look()
    expect(first.parts[SHEET]).toMatch(/ht="30".* customHeight|customHeight.* ht="30"/)
    await f.run('row-height:50')
    await f.run('col-width:40')
    await undo()
    await undo()
    expect(await look()).toEqual(first)
    await undo()
    await undo()
    expect(await look()).toEqual(opened)
    expect((await f.saved()).result, 'nothing left to save').toBe('unchanged')
  })

  it('Undo of a formats paste over a formula leaves the cell the format of its column', async () => {
    f.worksheet.getRange('F1').setFormula('=A1*2')
    await settle()
    const entry = () => f.state.editJournal.cells.get('data')?.get('0:5')
    const { style, styleReset } = entry()!
    replaceRangeStyles(f.runtime, f.worksheet.getRange('F1'), [[null]])
    expect(entry()).toMatchObject({ styleReset: true, style: { numberFormat: 'General' } })
    await undo()
    expect([entry()?.style, entry()?.styleReset]).toEqual([style, styleReset])
    expect(entry()?.formula).toBe('=A1*2')
    await redo()
    expect(entry()).toMatchObject({ styleReset: true, style: { numberFormat: 'General' } })
  })

  it.each<[string, ...(IStyleData | null)[]]>([
    ['no format twice', null, null],
    ['bold, then no format', { bl: 1 }, null],
    ['no format, then bold', null, { bl: 1 }],
    ['bold, then italic', { bl: 1 }, { it: 1 }],
  ])(
    'Undo of two formats pastes over a formula, %s, leaves it as it was',
    async (_name, ...pastes) => {
      f.worksheet.getRange('F1').setFormula('=A1*2')
      await settle()
      const states: unknown[] = []
      const now = async () => {
        const { style, styleReset, formula } = f.state.editJournal.cells.get('data')!.get('0:5')!
        return {
          style,
          styleReset,
          formula,
          cell: /<c r="F1".*?<\/c>/.exec((await file())[SHEET]!)![0],
        }
      }
      states.push(await now())
      for (const style of pastes) {
        replaceRangeStyles(f.runtime, f.worksheet.getRange('F1'), [[style]])
        await settle()
        states.push(await now())
      }
      for (const [step, at] of [
        [undo, 1],
        [undo, 0],
        [redo, 1],
        [redo, 2],
        [undo, 1],
        [undo, 0],
      ] as const) {
        await step()
        const { cell, ...entry } = states[at] as Awaited<ReturnType<typeof now>>
        expect(await now()).toEqual({ ...entry, cell })
      }
    },
  )

  it('a zoom, which is no step, outlives the Undo of the print setting before it', async () => {
    await f.run('page-layout:orientation:landscape')
    // the grid's view, which no test here has, zooms
    f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .registerCommand({ id: SET_ZOOM_OPERATION, type: CommandType.OPERATION, handler: () => true })
    await f.command(SET_ZOOM_OPERATION, { zoomRatio: 1.5 })
    const zoomed = (await f.saved()).parts[SHEET]
    expect(zoomed).toContain('zoomScale="150"')
    expect(zoomed).toContain('landscape')
    await undo()
    const sheet = (await f.saved()).parts[SHEET]
    expect(sheet).not.toContain('landscape')
    expect(sheet).toContain('zoomScale="150"')
  })
})

describe('while an assistant works', () => {
  /** an assistant's run that waits between its two edits, as for cells to load */
  const run = async (meanwhile: () => unknown) => {
    const batch = beginUndoBatch(f.runtime)
    const set = (setup: object) =>
      batch.own(() =>
        inOneStep(f.runtime, f.state, () => recordPageSetup(f.state.editJournal, 'data', setup)),
      )
    set({ orientation: 'landscape' })
    await settle()
    await meanwhile()
    await settle()
    set({ scale: 80 })
    batch.settle()
  }
  beforeEach(async () => {
    f = await editWorkbook(client, madeWorkbook())
  })

  it('what loads from the file, and a zoom, are not of its step', async () => {
    const definition = {} as never
    const allowed = [{ name: 'Input', sqref: 'B2', hasPassword: false }]
    await run(() => {
      f.state.pivotDefinitions.set('xl/pivotTables/pivotTable1.xml', definition)
      f.state.sheetProtectedRanges.set('data', allowed)
      recordPageSetup(f.state.editJournal, 'data', { zoomScale: 150 })
    })
    const setup = () => f.state.editJournal.pageSetup.get('data')
    for (const [step, expected] of [
      [undo, { zoomScale: 150 }],
      [redo, { orientation: 'landscape', scale: 80, zoomScale: 150 }],
      [undo, { zoomScale: 150 }],
    ] as const) {
      await step()
      expect(setup()).toEqual(expected)
      expect(f.state.pivotDefinitions.size).toBe(1)
      expect(f.state.sheetProtectedRanges.get('data')).toBe(allowed)
    }
  })

  it("a person's own edit is a step of its own, and what the run does after it another", async () => {
    const at = steps()
    await run(() => {
      f.worksheet.getRange('A9').setValue(999)
      handleApplyHeaderFooter(f.pageLayout, { header: { center: 'Draft' }, footer: null })
    })
    // the run, the number, the header, the rest of the run
    expect(steps() - at).toBe(4)
    const after = await file()
    const there = async () => {
      const { [SHEET]: sheet } = await file()
      return ['landscape', '999', 'Draft', 'scale="80"'].filter((part) => sheet!.includes(part))
    }
    expect(await there()).toHaveLength(4)
    await undo()
    expect(await there()).toEqual(['landscape', '999', 'Draft'])
    await undo()
    await undo()
    expect(await there()).toEqual(['landscape'])
    await undo()
    expect(await there()).toEqual([])
    for (let step = 0; step < 4; step++) await redo()
    expect(await file()).toEqual(after)
  })

  it.each([
    ['page settings', () => {}],
    ['cells and settings', (row: number) => f.worksheet.getRange(row, 5).setValue(row)],
  ])('Undo pressed in the wait, %s: the rest is a step of its own', async (_name, cell) => {
    for (const address of ['A8', 'A9']) f.worksheet.getRange(address).setValue(999)
    await settle()
    const batch = beginUndoBatch(f.runtime)
    const set = (setup: object, row: number) =>
      batch.own(() =>
        inOneStep(f.runtime, f.state, () => {
          recordPageSetup(f.state.editJournal, 'data', setup)
          cell(row)
        }),
      )
    set({ orientation: 'landscape' }, 1)
    await settle()
    await undo()
    set({ scale: 80 }, 2)
    await settle()
    batch.settle()
    await undo()
    const { [SHEET]: sheet } = await file()
    expect(sheet).not.toMatch(/landscape|scale=|r="F/)
    expect(f.worksheet.getRange('A9').getValue(), "the person's own edit").toBe(999)
  })

  it('Undo and Redo pressed in the wait: each part of the run keeps its settings with its cells', async () => {
    const batch = beginUndoBatch(f.runtime)
    const set = (setup: object, address: string) =>
      batch.own(() =>
        inOneStep(f.runtime, f.state, () => {
          recordPageSetup(f.state.editJournal, 'data', setup)
          f.worksheet.getRange(address).setValue(1)
        }),
      )
    /** which of the four changes the file has */
    const there = async () => {
      expect(f.pending.count, 'unsaved edits').toBe(journalSize(f.state.editJournal))
      const { [SHEET]: sheet } = await file()
      return ['r="F1"', 'landscape', 'r="F2"', 'scale="80"'].filter((part) => sheet!.includes(part))
    }
    set({ orientation: 'landscape' }, 'F1')
    await settle()
    const first = await there()
    await undo()
    expect(await there()).toEqual([])
    await redo()
    expect(await there()).toEqual(first)
    set({ scale: 80 }, 'F2')
    await settle()
    batch.settle()
    const all = await there()
    expect(all).toHaveLength(4)
    await undo()
    expect(await there()).toEqual(first)
    await undo()
    expect(await there()).toEqual([])
    await redo()
    await redo()
    expect(await there()).toEqual(all)
  })

  it('a run of 150 links is one step, however many parts it has', async () => {
    const at = steps()
    await f.runOps(
      Array.from({ length: 150 }, (_, row) => ({
        op: 'set_hyperlink' as const,
        sheetId: 'data',
        address: `A${row + 1}`,
        target: 'https://example.com',
      })),
    )
    expect(steps() - at).toBe(1)
    expect((await file())[SHEET]!.match(/<hyperlink /g)).toHaveLength(150)
    await undo()
    expect((await file())[SHEET]).not.toContain('<hyperlink ')
  })

  it('a command that waits for a question is not read: what loads meanwhile is no step', async () => {
    const allowed = [{ name: 'Input', sqref: 'B2', hasPassword: false }]
    f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .registerCommand({
        // the grid's own, for Delete Row with all rows selected
        id: 'sheet.command.remove-row-confirm',
        type: CommandType.COMMAND,
        handler: async () => {
          await settle()
          f.state.sheetProtectedRanges.set('data', allowed)
          return false
        },
      })
    const at = steps()
    await f.command('sheet.command.remove-row-confirm')
    expect(steps() - at).toBe(0)
  })
})

describe('the rows a filter hides', () => {
  /** rows 3 and 4 are hidden by the values that column A shows */
  const values = [20, 50, 60, 70, 80, 90, 100].map((value) => `<filter val="${value}"/>`).join('')
  beforeEach(async () => {
    const book = madeWorkbook(
      `<autoFilter ref="A1:D10"><filterColumn colId="0"><filters>${values}</filters></filterColumn></autoFilter>`,
    )
    const hidden = rewritten(book, {
      [SHEET]: (xml) => xml.replace(/<row r="([34])"/g, '<row r="$1" hidden="1"'),
    })
    f = await editWorkbook(client, hidden, 0, { rows: true })
  })
  /** the rows not to be seen, on the screen and in the file, counted from 1 */
  const hidden = async () => {
    const sheet = f.sheet().getSheet()
    const screen = Array.from({ length: 20 }, (_, row) => row).flatMap((row) =>
      sheet.getRowVisible(row) ? [] : row + 1,
    )
    const xml = (await f.saved()).parts[SHEET]!
    const file = Array.from(xml.matchAll(/<row r="(\d+)"[^>]*hidden="1"/g), ([, row]) =>
      Number(row),
    )
    return { screen, file }
  }
  const rows = (...list: number[]) => ({ screen: list, file: list })
  const only = (column: string, ...show: number[]) =>
    applyFilterCriteria(f.worksheet, column, { values: show.map(String) })

  it('rows inserted inside, another column filtered: each Undo gives back the rows it hid', async () => {
    f.worksheet.insertRowsBefore(4, 2)
    await settle()
    expect(await hidden()).toEqual(rows(3, 4))
    only('B', 21, 51)
    const filtered = await hidden()
    await undo()
    expect(await hidden(), 'the filter of B undone').toEqual(rows(3, 4))
    await undo()
    expect(await hidden(), 'the rows undone').toEqual(rows(3, 4))
    expect(f.pending.count, 'nothing left to save').toBe(0)
    await redo()
    await redo()
    expect(await hidden(), 'both again').toEqual(filtered)
  })

  it('a shown cell edited to a value not chosen, another column filtered: Undo shows its row', async () => {
    f.worksheet.getRange('A6').setValue(65)
    await settle()
    expect(await hidden()).toEqual(rows(3, 4))
    only('B', 21, 51, 61)
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
  })

  it('Clear and Filter taken off: Undo hides the same rows', async () => {
    f.worksheet.getRange('A6').setValue(65)
    await f.command('sheet.command.clear-filter-criteria')
    expect(await hidden()).toEqual(rows())
    await undo()
    expect(await hidden(), 'Clear undone').toEqual(rows(3, 4))
    f.worksheet.getFilter()!.remove()
    await settle()
    expect(await hidden()).toEqual(rows())
    await undo()
    expect(await hidden(), 'Filter undone').toEqual(rows(3, 4))
  })

  it('the header row deleted, which takes the filter off: Undo hides the same rows', async () => {
    f.worksheet.getRange('A6').setValue(65)
    f.worksheet.deleteRows(0, 1)
    await settle()
    expect(await hidden()).toEqual(rows())
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
    await redo()
    expect(await hidden()).toEqual(rows())
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
  })

  const block = (startRow: number) => ({
    startRow,
    endRow: startRow + 9,
    startColumn: 0,
    endColumn: 3,
  })
  /** Pastes the cut block with the changes that the grid's clipboard makes, through our wrapper. */
  const cutAndPaste = () => {
    const injector = f.runtime.univer.__getInjector()
    const at = { fromUnitId: f.workbook.getId(), toUnitId: f.workbook.getId() }
    const clipboard = {
      _getPastedRange: () => null,
      _pasteInternal: async (_copyId: string, _pasteType: string) => {
        const { redos, undos } = getMoveRangeCommandMutations(
          injector,
          {
            ...at,
            fromSubUnitId: 'data',
            toSubUnitId: 'data',
            fromRange: block(0),
            toRange: block(12),
          },
          { includeAutoHeight: false },
        )!
        sequenceExecute(redos, injector.get(ICommandService))
        injector
          .get(IUndoRedoService)
          .pushUndoRedo({ unitID: at.toUnitId, undoMutations: undos, redoMutations: redos })
        return true
      },
    }
    injector.add([
      ISheetClipboardService,
      { useValue: clipboard as unknown as ISheetClipboardService },
    ])
    installClipboardAnchorTile(f.runtime, f.refs.lazyWorkbookRef)
    return clipboard._pasteInternal('cut', 'default-paste')
  }
  it.each([
    [
      'the filtered block moved',
      () => f.command('sheet.command.move-range', { fromRange: block(0), toRange: block(12) }),
    ],
    ['the filtered block cut and pasted', cutAndPaste],
    ['its sheet deleted from the tab', () => f.command('sheet.command.remove-sheet')],
    ['a column inserted', () => f.worksheet.insertColumnsBefore(0, 1)],
    ['the filter applied again', () => f.command('sheet.command.re-calc-filter')],
    ['rows inside deleted', () => f.worksheet.deleteRows(7, 1)],
  ])('%s, with a cell edited since the filter: Undo hides the same rows', async (_name, edit) => {
    f.worksheet.getRange('A6').setValue(65)
    await settle()
    await edit()
    await settle()
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
    await redo()
    await undo()
    expect(await hidden(), 'again').toEqual(rows(3, 4))
  })

  it('a row hidden by hand too: Undo of the filter hides it in the file as on the screen', async () => {
    f.worksheet.hideRows(6, 1)
    await settle()
    expect(await hidden()).toEqual(rows(3, 4, 7))
    const pending = f.pending.count
    only('B', 21, 51, 61)
    await settle()
    await undo()
    expect(await hidden()).toEqual(rows(3, 4, 7))
    expect(f.pending.count).toBe(pending)
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
  })

  it('rows that load after an insertion stay hidden when it is undone', async () => {
    // of the file only row 3 is there yet
    f.state.flags.preloadComplete = false
    const filters = f.runtime.univer.__getInjector().get(SheetsFilterService)
    filters.getFilterModel(f.workbook.getId(), 'data')!.filteredOutRows = new Set([2])
    f.worksheet.insertRowsBefore(1, 1)
    await settle()
    applyRowProperties(f.runtime, f.worksheet, f.state, 'data', [{ row: 4, hidden: true } as never])
    await settle()
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
  })

  it('two columns filtered in one step of the assistant: one Undo, one Redo', async () => {
    f.worksheet.getRange('A6').setValue(65)
    await settle()
    const at = steps()
    await f.runOps([
      { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['21', '51', '61', '71'] },
      { op: 'set_filter_criteria', sheetId: 'data', column: 'C', values: ['22', '52', '62'] },
    ])
    await settle()
    expect(steps() - at).toBe(1)
    const filtered = await hidden()
    await undo()
    expect(await hidden()).toEqual(rows(3, 4))
    await redo()
    expect(await hidden()).toEqual(filtered)
  })
})

it('Undo of deleted rows and columns gives each its own size and hiding back', async () => {
  f = await editWorkbook(client, madeWorkbook(), 0, { rows: true })
  const { worksheet } = f
  worksheet.hideRows(4, 1)
  worksheet.setRowHeight(5, 50)
  worksheet.hideColumns(3, 1)
  worksheet.setColumnWidth(4, 200)
  await settle()
  const lines = () => {
    const sheet = worksheet.getSheet()
    const at = [2, 3, 4, 5, 6]
    return {
      rows: at.map((row) => sheet.getRowVisible(row) && worksheet.getRowHeight(row)),
      columns: at.map((column) => sheet.getColVisible(column) && worksheet.getColumnWidth(column)),
    }
  }
  const before = lines()
  expect(before.rows[2]).toBe(false)
  expect(before.columns[1]).toBe(false)
  worksheet.deleteRows(2, 5)
  worksheet.deleteColumns(1, 5)
  await settle()
  await undo()
  await undo()
  expect(lines()).toEqual(before)
})
