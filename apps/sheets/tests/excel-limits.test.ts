// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Limits: Excel's own limits are held where an edit is
// recorded, so whatever is done in the grid gives a request the save takes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as shift from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { csvToXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import {
  applyCellEditsToXlsx,
  readBasicWorkbook,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { activeSheetCsvRequest } from '../src/renderer/csv-export'
import { csvForm } from '../src/renderer/csv-source'
import { handleApplyHeaderFooter } from '../src/renderer/header-footer-apply'
import { normalizeLinkTarget } from '../src/renderer/univer-sync'
import { handleSave } from '../src/renderer/save-actions'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api/save-schema'
import type { WorkbookSaveRequest } from '../src/shared/desktop-api'
import { characterWidthToPixels, paddedBaseColumnWidth } from '../src/renderer/univer-sync/load'
import { installFormulaParser } from '../src/renderer/formula-parser'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let dispose = () => {}
afterEach(() => {
  dispose()
  dispose = () => {}
  vi.unstubAllGlobals()
})

function open() {
  const f = ribbonOpsFixture()
  dispose = f.dispose
  // the fixture's file has no session id of the bridge's own form
  Object.assign(f.state.file, { sessionId: '5d4f6f7a-1c2b-4e3d-9a8f-0b1c2d3e4f5a' })
  const command = async (id: string, params: object = {}) => {
    await f.runtime.univerAPI.executeCommand(id, { subUnitId: 'data', ...params })
    await settle()
  }
  /** the request a Save sends, as the bridge reads it; null: nothing to save */
  const save = async (): Promise<WorkbookSaveRequest | null> => {
    let request: WorkbookSaveRequest | null = null
    vi.stubGlobal('desktopApi', {
      saveWorkbookEdits: async (raw: unknown) => {
        request = workbookSaveRequestSchema.parse(raw)
        return {}
      },
    })
    let refusal = ''
    await handleSave(
      { univerRef: f.refs.univerRef, lazyWorkbookRef: f.refs.lazyWorkbookRef, setMessage() {} },
      true,
      (message) => (refusal = message),
    )
    expect(refusal).toBe('')
    return request
  }
  const names = () => f.workbook.getSheets().map((sheet) => sheet.getSheetName())
  const grid = () => f.sheet().getSheet()
  const rename = (name: string) => command('sheet.command.set-worksheet-name', { name })
  return { ...f, command, save, names, grid, rename }
}

describe('sheet names', () => {
  it('a copy of a sheet with a 25-character name fits 31 and the workbook saves', async () => {
    const f = open()
    await f.rename('Regional Sales by Quarter')
    await f.command('sheet.command.copy-sheet')
    await f.command('sheet.command.copy-sheet')
    const names = f.names().filter((name) => name.startsWith('Regional'))
    expect(new Set(names).size).toBe(3)
    expect(names.every((name) => name.length <= 31)).toBe(true)
    expect((await f.save())!.sheetOps).toHaveLength(3)
  })

  it('a copy whose name would be cut is numbered after its sheet', async () => {
    const f = open()
    await f.rename('Regional Sales Summary FY2026 Q')
    await f.command('sheet.command.copy-sheet')
    expect(f.names()).toContain('Regional Sales Summary FY20 (2)')
    await f.save()
  })

  it('a name over 31 characters and the reserved History are corrected as they are given', async () => {
    const f = open()
    await f.rename('x'.repeat(32))
    expect(f.names()).toContain('x'.repeat(31))
    expect(f.messages.at(-1)).toContain(`"${'x'.repeat(31)}"`)
    await f.rename('history')
    expect(f.names()).toContain('history (2)')
    expect(f.messages.at(-1)).toContain('"history (2)"')
    const said = f.messages.length
    await f.rename('Sales')
    expect(f.messages).toHaveLength(said)
    await f.command('sheet.command.insert-sheet', { sheet: { name: 'History' } })
    expect(f.names()).toContain('History (2)')
    await f.save()
  })

  it("a new sheet has Excel's cell size, with which it opens again", async () => {
    const f = open()
    await f.command('sheet.command.insert-sheet')
    const { defaultColumnWidth, defaultRowHeight } = f.workbook
      .getSheets()
      .at(-1)!
      .getSheet()
      .getConfig()
    // what a sheet of a file without sizes of its own opens with, measured with this machine's font
    expect(defaultColumnWidth).toBe(characterWidthToPixels(paddedBaseColumnWidth(null)))
    expect(defaultRowHeight).toBe(20)
  })

  it('a deleted sheet of the file comes back under its own name', async () => {
    const f = open()
    await f.command('sheet.command.remove-sheet', { subUnitId: 'total' })
    f.runtime.univerAPI.undo()
    await settle()
    expect(f.names()).toEqual(['Data', 'Total'])
  })
})

describe('row heights and column widths', () => {
  it('row height 0 and column width 0 hide, as in Excel, and Undo shows them again', async () => {
    const f = open()
    f.select('B2:C3')
    await f.run('row-height:0')
    await f.run('col-width:0')
    expect([1, 2].map((row) => f.grid().getRowVisible(row))).toEqual([false, false])
    expect([1, 2].map((column) => f.grid().getColVisible(column))).toEqual([false, false])
    expect((await f.save())!.structuralOps).toEqual([
      { sheetId: 'data', kind: 'set-rows-hidden', start: 1, end: 2, hidden: true },
      { sheetId: 'data', kind: 'set-cols-hidden', start: 1, end: 2, hidden: true },
    ])
    f.runtime.univerAPI.undo()
    f.runtime.univerAPI.undo()
    await settle()
    expect(f.grid().getRowVisible(1) && f.grid().getColVisible(1)).toBe(true)
  })

  it('stop at 409.5 points and 255 characters, however they are set', async () => {
    const f = open()
    f.sheet().setRowHeightsForced(1, 1, 546)
    f.sheet().setRowHeightsForced(2, 1, 547)
    f.sheet().setColumnWidths(1, 1, 4000)
    await settle()
    expect([1, 2].map((row) => f.grid().getRowHeight(row))).toEqual([546, 546])
    const sizes = (await f.save())!.structuralOps.map((op) => ('size' in op ? op.size : null))
    expect(sizes.slice(0, 2)).toEqual([409.5, 409.5])
    expect(sizes[2]).toBeGreaterThan(254)
    expect(sizes[2]).toBeLessThanOrEqual(255)
  })

  it('widths given one column at a time, as by AutoFit, are one operation a run of equal columns', async () => {
    const f = open()
    await f.command('sheet.mutation.set-worksheet-col-width', {
      unitId: f.workbook.getId(),
      ranges: [{ startRow: 0, endRow: 9, startColumn: 0, endColumn: 9 }],
      colWidth: Object.fromEntries(Array.from({ length: 10 }, (_, at) => [at, at < 5 ? 90 : 120])),
    })
    expect((await f.save())!.structuralOps).toMatchObject([
      { kind: 'set-col-size', start: 0, end: 4 },
      { kind: 'set-col-size', start: 5, end: 9 },
    ])
  })
})

describe('cell contents', () => {
  const values = async (f: ReturnType<typeof open>) =>
    (await f.save())!.edits.map((edit) => String(edit.value).length)

  it('a text over 32,767 characters is cut and said, and Undo takes the edit back', async () => {
    const f = open()
    f.sheet().getRange('B2').setValue('before')
    f.sheet().getRange('B2').setValue('x'.repeat(32_767))
    await settle()
    expect(f.messages.join()).not.toMatch(/32,767/)
    f.sheet()
      .getRange('B2')
      .setValue(`${'x'.repeat(32_766)}😀 and more`)
    await settle()
    expect(f.messages.at(-1)).toMatch(/32,767/)
    // never half of the emoji
    expect(await values(f)).toEqual([32_766])
    f.runtime.univerAPI.undo()
    f.runtime.univerAPI.undo()
    await settle()
    expect(f.sheet().getRange('B2').getValue()).toBe('before')
  })

  it('Undo gives back the whole text of a CSV cell past the limit, and it is saved whole', async () => {
    const f = open()
    const whole = 'c'.repeat(40_000)
    // as loaded: no command, so nothing is held or recorded
    f.grid().getCellMatrix().setValue(1, 1, { v: whole, t: 1 })
    const text = `a,b\n1,${whole}\n`
    /** B2 as a real save writes it: of the CSV, and of a workbook that holds the same */
    const saved = async () => {
      const moves = () => f.state.editJournal.cellMoves.get('data')
      const form = csvForm(text, { name: 'a.csv', textDelimiter: ',' }, 'csv', moves)
      const csv = await activeSheetCsvRequest(f.refs, 'csv', form)
      const edits = (await f.save())?.edits ?? []
      const { buffer } = await applyCellEditsToXlsx(
        await csvToXlsxBuffer(text, 'Data'),
        edits.map(({ value, formula, sheetId: _, ...edit }) => ({
          ...edit,
          sheetName: 'Data',
          cell: { value, formula },
        })),
      )
      const [sheet] = (await readBasicWorkbook(buffer)).snapshot.sheets
      return {
        csv: (csv as { content: string }).content.match(/[cx]{100,}/g),
        workbook: sheet!.cells.B2?.value,
      }
    }
    const b2 = f.sheet().getRange('B2')
    const long = 'x'.repeat(50_000)
    b2.setValue(long)
    await settle()
    expect(String(b2.getValue())).toHaveLength(32_767)
    for (let round = 0; round < 2; round += 1) {
      f.runtime.univerAPI.undo()
      await settle()
      expect(b2.getValue() === whole).toBe(true)
      const undone = await saved()
      expect(undone.csv!.map((one) => one === whole)).toEqual([true])
      expect(undone.workbook === whole).toBe(true)
      f.runtime.univerAPI.redo()
      await settle()
      expect(String(b2.getValue())).toHaveLength(32_767)
      expect((await saved()).workbook).toBe('x'.repeat(32_767))
    }
  })

  it('lines typed in one cell are cut as one text', async () => {
    const f = open()
    const text = `${'a'.repeat(20_000)}\r${'b'.repeat(20_000)}`
    f.sheet()
      .getRange('B2')
      .setValue({
        p: {
          id: 'p',
          documentStyle: {},
          body: {
            dataStream: `${text}\r\n`,
            textRuns: [{ st: 19_990, ed: 40_000, ts: { bl: 1 } }],
            paragraphs: [{ startIndex: 20_000 }, { startIndex: 40_001 }],
            sectionBreaks: [{ startIndex: 40_002 }],
          },
        },
      })
    await settle()
    const [edit] = (await f.save())!.edits
    expect(edit!.value).toBe(`${'a'.repeat(20_000)}\n${'b'.repeat(12_766)}`)
    expect(edit!.rich).toBeUndefined()
  })

  it('a formula over 8,192 characters is not entered and the message says why', async () => {
    const f = open()
    // one flat list: a sum of 4,095 terms is as deep as the grid's engine can go
    const sum = (length: number) => `=SUM(${'1,'.repeat(length)}`.slice(0, length - 2) + '1)'
    f.sheet().getRange('B2').setFormula(sum(8_191))
    f.sheet().getRange('B3').setFormula(sum(8_193))
    await settle()
    expect(f.messages.at(-1)).toMatch(/8,192/)
    // written in pieces of 255 characters it would pass the limit
    f.sheet()
      .getRange('B4')
      .setFormula(`="${'q'.repeat(8_150)}"`)
    await settle()
    expect((await f.save())!.edits.map((edit) => edit.row)).toEqual([1])
  })

  it('a transposed copy reports an expensive shifted formula and keeps the target', async ({
    onTestFinished,
  }) => {
    const f = open()
    onTestFinished(installFormulaParser(f.runtime).dispose)
    f.sheet().getRange('D3').setValue(42)
    f.sheet().getRange('B1').setFormula('=COUNTIF(F$1:F1999,G$1:G1999)')
    const result = await f.runOps([
      { op: 'copy_range', sheetId: 'data', source: 'A1:B1', target: 'D3', transpose: true },
    ])
    expect(f.sheet().getRange('D3:D4').getValues()).toEqual([[42], [null]])
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/freeze/) })
  })

  it('a streamed copy shifts the formula once for pinning and writing', async () => {
    const f = ribbonOpsFixture(false)
    dispose = f.dispose
    vi.stubGlobal('desktopApi', {
      readWorkbookRange: async () => ({
        cells: [{ row: 0, column: 0, formula: '=B1+1', value: 3 }],
        rows: [],
        merges: [],
        hyperlinks: [],
        indexingComplete: true,
      }),
    })
    const offsets = vi.spyOn(shift, 'offsetFormulaRefs')
    const result = await f.runOps([
      { op: 'copy_range', sheetId: 'data', source: 'A1', target: 'C1' },
    ])
    expect(result).toMatchObject({ ok: true })
    expect(f.sheet().getRange('C1').getFormula()).toBe('=D1+1')
    expect(offsets).toHaveBeenCalledTimes(1)
  })

  it('an assistant write of simple formulas needs no sheet list', async ({ onTestFinished }) => {
    const f = open()
    onTestFinished(installFormulaParser(f.runtime).dispose)
    const sheets = vi.spyOn(f.workbook, 'getSheets')
    const result = await f.runOps([
      { op: 'set_range', sheetId: 'data', start: 'A1', values: [['=1'], ['=2'], ['=3']] },
    ])
    expect(result.ok).toBe(true)
    expect(f.sheet().getRange('A1:A3').getFormulas()).toEqual([['=1'], ['=2'], ['=3']])
    expect(sheets).not.toHaveBeenCalled()
  })

  it('a refused formula leaves the other writes of an assistant plan untouched', async () => {
    const f = open()
    const result = await f.runOps([
      { op: 'set_cell', sheetId: 'data', address: 'A1', value: 42 },
      { op: 'set_formula', sheetId: 'data', address: 'A2', formula: `="${'q'.repeat(8150)}"` },
    ])
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/8,192/) })
    expect(f.sheet().getRange('A1').getValue()).toBe(2)
    expect(await f.save()).toBeNull()
  })

  it('a link past the limit is not one, with the https:// a bare address gets', () => {
    for (const link of ['https://e.com/', 'e.com/'])
      for (const length of [2_070, 2_079, 2_083, 2_084])
        expect(normalizeLinkTarget(link.padEnd(length, 'x'))?.length ?? 0).toBeLessThanOrEqual(
          2_083,
        )
  })

  it('a header whose parts pass 255 characters together is refused in the dialog', async () => {
    const f = open()
    const parts = (right: number) => ({ left: 'l'.repeat(120), right: 'r'.repeat(right) })
    const apply = (right: number) =>
      handleApplyHeaderFooter(f.pageLayout, { header: parts(right), footer: null })
    expect(apply(132)).toMatch(/255/)
    expect(f.state.editJournal.pageSetup.size).toBe(0)
    expect(apply(131)).toBeNull()
    await f.save()
  })
})

/** a repeatable 0..1 sequence */
function sequence(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

describe('any sequence of grid operations', () => {
  it.each([1, 2, 3, 4, 5, 6])(
    'gives a request the save takes (%i)',
    async (seed) => {
      const f = open()
      const random = sequence(seed)
      const pick = <T>(...values: T[]): T => values[Math.floor(random() * values.length)]!
      const line = () => Math.floor(random() * 6)
      const rows = (id: string) =>
        f.command(`sheet.command.${id}`, {
          range: { startRow: 1, endRow: 1 + line(), startColumn: 0, endColumn: 9, rangeType: 1 },
        })
      const steps: (() => unknown)[] = [
        () => f.rename('n'.repeat(pick(1, 24, 25, 30, 31, 32, 60))),
        () => f.rename(pick('History', "it's'", "'quoted'", 'a/b', 'Data', 'end ')),
        () => f.command('sheet.command.copy-sheet'),
        () => f.command('sheet.command.insert-sheet'),
        () => f.run(`row-height:${pick(0, 0.1, 15, 409.5)}`),
        () => f.run(`col-width:${pick(0, 0.01, 8, 255)}`),
        () => f.sheet().setRowHeightsForced(line(), 1 + line(), pick(1, 546, 547, 2_000)),
        () => f.sheet().setColumnWidths(line(), 1 + line(), pick(1, 1_785, 1_790, 9_000)),
        () => f.sheet().hideRows(line(), 1 + line()),
        () => rows('remove-row'),
        () =>
          f
            .sheet()
            .getRange(`A${1 + line()}:C${1 + line()}`)
            .merge({ isForceMerge: true }),
        () => {
          const text = 't'.repeat(pick(0, 1, 32_767, 32_768, 50_000))
          f.sheet()
            .getRange(`B${1 + line()}`)
            .setValue(text)
        },
        () =>
          f
            .sheet()
            .getRange(`C${1 + line()}`)
            .setFormula(`="${'q'.repeat(pick(1, 255, 8_150, 9_000))}"`),
        () => f.run(`link-set:${encodeURIComponent('e.com/'.padEnd(pick(9, 2_076, 2_083), 'x'))}`),
        () => f.runtime.univerAPI.undo(),
        () => f.runtime.univerAPI.undo(),
        () => f.runtime.univerAPI.redo(),
      ]
      // the first edit registers Undo
      f.sheet().getRange('A1').setValue('start')
      await settle()
      for (let step = 1; step <= 24; step += 1) {
        f.select(`B${1 + line()}:D${6 + line()}`)
        await pick(...steps)()
        await settle()
        if (step % 6 === 0) await f.save()
      }
    },
    60_000,
  )
})
