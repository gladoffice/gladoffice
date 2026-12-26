// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Many references leave Univer's index in one pass (docs/spec/editors/spreadsheet.md, Rows inserted
// above many formulas): what is found, calculated and shown stays what Univer's own way gives.
import { RTree } from '@univerjs/core'
import { DependencyManagerService, IDependencyManagerService } from '@univerjs/engine-formula'
import { afterEach, expect, it, vi } from 'vitest'
import { installBulkReferenceRemoval, SWEEP_FROM } from '../src/renderer/bulk-reference-removal'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { trickyBook } from './helpers/formula-book'
import type { Edit } from './helpers/formula-oracle'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'
import { randomBelow } from './helpers/random-below'

afterEach(closeWorkbooks)

const ROWS = 60
const box = (
  startRow: number,
  startColumn: number,
  endRow = startRow,
  endColumn = startColumn,
) => ({
  startRow,
  startColumn,
  endRow,
  endColumn,
})
const on = (sheetId: string, range: ReturnType<typeof box>) => ({ unitId: 'book', sheetId, range })
type Tree = Parameters<DependencyManagerService['addDependencyRTreeCache']>[0]
type Node = Parameters<DependencyManagerService['addFormulaDependencyByDefinedName']>[1]

function installed(service: DependencyManagerService) {
  const injector = { get: () => service }
  installBulkReferenceRemoval({
    univer: { __getInjector: () => injector },
  } as unknown as UniverRuntime)
  return service
}

/** Formula `treeId` at a cell, with references of every kind; every seventh reads a name. */
function add(service: DependencyManagerService, row: number, column: number, treeId: number) {
  const kinds = [
    [on('one', box(row, 0)), on('one', box(row, 1))],
    [on('one', box(row, 0, row, 3)), on('one', box(row, 0, row, 3))],
    [on('one', box(0, 0, row, 0)), on('two', box(row, 2))],
    [on('one', box(row, 0)), on('two', box(0, 1, 30, 2))],
    [on('two', box(0, 2, 999, 2)), on('one', box(row, 5))],
  ]
  const tree = { treeId, unitId: 'book', rangeList: kinds[(row + column) % 5] } as unknown as Tree
  if (service.getFormulaDependency('book', 'one', row, column) == null) {
    service.addFormulaDependency('book', 'one', row, column, tree)
    if (treeId % 7 === 0)
      service.addFormulaDependencyByDefinedName(tree, {
        getDefinedNames: () => ['Rate'],
      } as unknown as Node)
  }
  service.addDependencyRTreeCache(tree)
}

function readers(service: DependencyManagerService) {
  service.openKdTree()
  const found = ['one', 'two'].flatMap((sheet) =>
    Array.from({ length: ROWS * 6 }, (_, at) => box(Math.floor(at / 6), at % 6))
      .concat(box(0, 0, 999, 0), box(5, 0, 5, 99), box(10, 1, 20, 2))
      .map((range) =>
        [...service.searchDependency([on(sheet, range)])].map(Number).sort((a, b) => a - b),
      ),
  )
  service.closeKdTree()
  return found
}

it('finds the readers of every cell that a removal one by one leaves', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const pick = randomBelow(seed)
    const both = [new DependencyManagerService(), installed(new DependencyManagerService())]
    let id = 0
    const cells = Array.from({ length: ROWS * 5 }, (_, at) => [Math.floor(at / 5), at % 5] as const)
    for (const [row, column] of cells) {
      for (const service of both) add(service, row, column, id)
      id++
    }
    for (let round = 0; round < 5; round++) {
      // few and many, and a sheet emptied while removals wait
      const share = [3, 30, 100][pick(3)]!
      const gone = cells.filter(() => pick(100) < share)
      for (const service of both)
        for (const [row, column] of gone)
          service.removeFormulaDependency('book', 'one', row, column)
      if (pick(3) === 0) {
        for (const service of both) service.removeFormulaDependencyByDefinedName('book', 'Rate')
        // the engine gives these their references again, under the id they had
        for (const [row, column] of cells) {
          const kept = both[0]!.getFormulaDependency('book', 'one', row, column)
          if (kept != null && kept % 7 === 0)
            for (const service of both) add(service, row, column, kept)
        }
      }
      if (pick(5) === 0) for (const service of both) service.clearFormulaDependency('book', 'one')
      expect(readers(both[1]!), `seed ${seed}, round ${round}`).toEqual(readers(both[0]!))
      for (const [row, column] of gone) {
        if (pick(4) === 0) continue
        for (const service of both) add(service, row, column, id)
        id++
      }
      expect(readers(both[1]!), `seed ${seed}, round ${round}`).toEqual(readers(both[0]!))
    }
  }
})

it('takes many formulas over one table out without a search for each', () => {
  const univers = RTree.prototype as unknown as { _removeRTreeItem(): void }
  const search = vi.spyOn(univers, '_removeRTreeItem')
  const service = installed(new DependencyManagerService())
  for (let row = 0; row < SWEEP_FROM; row++) add(service, row * 5 + 3, 0, row)
  for (let row = 0; row < SWEEP_FROM; row++)
    service.removeFormulaDependency('book', 'one', row * 5 + 3, 0)
  expect(service.searchDependency([on('two', box(4, 1))]).size).toBe(0)
  expect(search).not.toHaveBeenCalled()
  search.mockRestore()
})

const EDITS: (Edit | 'univer.command.undo' | 'univer.command.redo')[] = [
  { kind: 'insert', sheet: 'Ledger', axis: 'row', at: 1, count: 1 },
  'univer.command.undo',
  'univer.command.redo',
  { kind: 'type', sheet: 'Ledger', row: 3, column: 1, text: '7' },
  { kind: 'delete', sheet: 'Ledger', axis: 'row', at: 12, count: 3 },
  'univer.command.undo',
  { kind: 'reorder', sheet: 'Ledger', from: 20, count: 2, before: 30 },
  { kind: 'insert', sheet: 'Stock', axis: 'row', at: 1, count: 1 },
  { kind: 'type', sheet: 'Stock', row: 2, column: 1, text: '50' },
  { kind: 'type', sheet: 'Rates', row: 0, column: 0, text: '0.5' },
]

async function calculated(stock: boolean) {
  const rows = Array.from({ length: 60 }, (_, at) => at + 10)
  const more = Object.fromEntries(
    rows.flatMap((n) => [
      [`B${n}`, n],
      [`I${n}`, { f: `B${n}*TaxRate`, v: n / 4 }],
      [`J${n}`, { f: `SUM(B$2:B${n})` }],
      [`K${n}`, { f: `VLOOKUP(5,Stock!$B$2:$C$4,2,FALSE)+B${n}` }],
      [`L${n}`, { f: `SUM(Stock!B:B)+I${n}` }],
    ]),
  )
  const book = await liveWorkbook(trickyBook(more))
  if (stock) {
    const service = book.runtime.univer.__getInjector().get(IDependencyManagerService)
    const { bulkRemove, bulkInsert, bulkSearch, clear } = RTree.prototype
    Object.assign((service as unknown as { _dependencyRTreeCache: RTree })._dependencyRTreeCache, {
      bulkRemove,
      bulkInsert,
      bulkSearch,
      clear,
    })
  }
  const { univerAPI } = book.runtime
  let cells = new Set<string>()
  univerAPI.addEvent(univerAPI.Event.CommandExecuted, ({ id, params }) => {
    if (id !== 'formula.mutation.set-formula-calculation-result') return
    const { unitData } = params as {
      unitData: Record<string, Record<string, Record<string, Record<string, { v?: unknown }>>>>
    }
    for (const sheets of Object.values(unitData))
      for (const [sheet, matrix] of Object.entries(sheets))
        for (const [row, columns] of Object.entries(matrix ?? {}))
          for (const [column, cell] of Object.entries(columns))
            cells.add(`${sheet} ${row} ${column} ${String(cell?.v)}`)
  })
  const steps: unknown[] = []
  for (const edit of EDITS) {
    cells = new Set()
    expect(await (typeof edit === 'string' ? book.run(edit) : perform(book, edit))).toBe(true)
    await book.settle()
    const shown = book
      .formulasShown()
      .map(({ sheet, row, column, formula }) => [
        `${sheet} ${row} ${column} ${formula}`,
        book.sheet(sheet).getRange(row, column).getCellData()?.v,
      ])
    steps.push({ edit, cells: [...cells].sort(), shown })
  }
  const sum = Array.from({ length: 68 }, (_, at) => Number(book.cell('Ledger', `B${at + 3}`)))
  const totals = [book.cell('Ledger', 'J70'), `=SUM(B$3:B70) → ${sum.reduce((a, b) => a + b, 0)}`]
  await closeWorkbooks()
  return { steps, totals, counts: steps.map((step) => (step as { cells: string[] }).cells.length) }
}

it('calculates the same cells to the same values after inserts, deletes, moves, Undo and Redo', async () => {
  const [ours, stock] = [await calculated(false), await calculated(true)]
  expect(ours.steps).toEqual(stock.steps)
  expect(ours.counts.every((count) => count > 0)).toBe(true)
  expect(ours.totals[0]).toBe(ours.totals[1])
}, 120_000)
