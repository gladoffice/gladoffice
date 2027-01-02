// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Merging keeps the first value of a range: the person and the assistant are told how many
// others went (docs/spec/editors/spreadsheet.md, Merging cells).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { format } from '@gladoffice/i18n'
import { setModuleLang } from '../src/renderer/i18n/locale'
import { loadSheetsStrings, translateSheets } from '../src/renderer/i18n/strings'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { aiBulkUndoGate } from '../src/renderer/univer-state'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let f: ReturnType<typeof ribbonOpsFixture>
let toasts: ToastData[]
beforeEach(() => {
  f = ribbonOpsFixture()
  toasts = []
  setToastEmitter((toast) => toasts.push(toast))
})
afterEach(() => {
  setToastEmitter(null)
  f.dispose()
})

const range = (a1: string) => f.sheet().getRange(a1)
const fill = (rows: (string | number | null)[][]) =>
  range(`F11:H${10 + rows.length}`).setValues(rows.map((row) => row.map((v) => ({ v }))))
const values = (a1: string) =>
  range(a1)
    .getValues()
    .map((row) => row.map((cell) => cell ?? null))
const merge = async (a1: string, kind: string) => {
  f.select(a1)
  await f.run(`merge:${kind}`)
}
const said = () => toasts.map(({ text, kind }) => [text, kind])
const cleared = (cells: string) => [
  [`Merging keeps only the first value. ${cells} cleared. Undo brings the values back.`, 'info'],
]

describe('merging over filled cells', () => {
  it('merging cells shows the local plural for the cleared count', async () => {
    try {
      for (const lang of ['pl', 'ru'] as const) {
        await loadSheetsStrings(lang)
        setModuleLang(lang)
        fill([[1, 2, 3]])
        await merge('F11:H11', 'cells')
        const pattern = translateSheets(lang, 'appMergeCleared')
        expect.soft(toasts.at(-1)?.text).toBe(format(pattern, { count: 2 }, lang))
        await f.runtime.univerAPI.undo()
        await settle()
      }
    } finally {
      setModuleLang('en')
    }
  })

  it.each(['center', 'cells'])(
    'merge:%s says once how many cells it cleared, and Undo brings them back',
    async (kind) => {
      fill([
        ['a', 0, null],
        [null, 'd', 'e'],
      ])
      await merge('F11:H12', kind)
      expect(said()).toEqual(cleared('3 cells'))
      expect(values('F11')).toEqual([['a']])
      await f.runtime.univerAPI.undo()
      await settle()
      expect(values('F11:H12')).toEqual([
        ['a', 0, null],
        [null, 'd', 'e'],
      ])
      expect(toasts).toHaveLength(1)
    },
  )

  it('Merge Across counts the cells of all its rows in one notice', async () => {
    fill([
      ['a', 'b', 'c'],
      ['d', null, null],
      [null, 'e', 'f'],
    ])
    await merge('F11:H13', 'across')
    expect(said()).toEqual(cleared('3 cells'))
    expect(values('F11:F13')).toEqual([['a'], ['d'], ['e']])
  })

  it('one cleared cell is said in the singular, and a formula counts whatever it shows', async () => {
    fill([['a', null, null]])
    range('G11').setFormula('=""')
    await merge('F11:H11', 'cells')
    expect(said()).toEqual(cleared('1 cell'))
  })

  it.each(['center', 'cells', 'across'])(
    'merge:%s says nothing when no value is lost',
    async (kind) => {
      // the only value moves to the corner; an empty text is no value
      fill([[null, 'b', '']])
      range('H11').setBackgroundColor('#ff0000')
      await merge('F11:H11', kind)
      expect(values('F11')).toEqual([['b']])
      expect(f.sheet().getMergedRanges()).toHaveLength(1)
      expect(toasts).toEqual([])
    },
  )

  it('a merge that is refused says nothing about cleared cells', async () => {
    fill([['a', 'b', 'c']])
    f.state.file.sheets
      .find((sheet) => sheet.id === 'data')!
      .pivotRanges.push({ startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 })
    for (const kind of ['cells', 'across']) await merge('F11:H11', kind)
    expect(values('F11:H11')).toEqual([['a', 'b', 'c']])
    expect(toasts).toEqual([])
  })

  it('a merge too large for the undo history does not promise Undo', async () => {
    fill([['a', 'b', 'c']])
    const plan = planFromOps(
      [{ op: 'merge_cells', sheetId: 'data', range: 'F11:H11' }],
      f.workbook,
      'ribbon',
    )
    await applyChangePlan(plan, f.executorContext(), {
      userFacing: true,
      agentGuard: {
        assertCurrent() {},
        // a write runs once the batch is open: its count is then at the limit
        commit(write) {
          aiBulkUndoGate.cells = 100_000
          write()
        },
        ifAlone: (write) => (write(), true),
        landed() {},
      },
    })
    expect(said()).toEqual([
      ['Merging keeps only the first value. 2 cells cleared. This is too large to undo.', 'info'],
    ])
  })

  it("the assistant's merge_cells reports the cleared cells in its result, not in a toast", async () => {
    fill([['a', 'b', 'c']])
    const run = (a1: string) =>
      applyChangePlan(
        planFromOps([{ op: 'merge_cells', sheetId: 'data', range: a1 }], f.workbook, 'ai'),
        f.executorContext(),
      )
    expect(await run('F11:H11')).toEqual({
      ok: true,
      notices: [
        'merge_cells F11:H11: Merging keeps only the first value. 2 cells cleared. Undo brings the values back.',
      ],
    })
    expect(await run('F13:H13')).toEqual({ ok: true })
    expect(toasts).toEqual([])
  })
})
