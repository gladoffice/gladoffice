// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Names of new tables and PivotTables: a name the file has is never
// given again, as the save refuses it and nothing could be saved any more.
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { afterAll, afterEach, expect, it } from 'vitest'
import { namesProtection } from '../src/renderer/app/names-protection'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const table = (range: string, name?: string): WorkbookOperation => ({
  op: 'add_table',
  sheetId: 'data',
  range,
  ...(name ? { name } : {}),
})
const pivot = (targetCell: string, name?: string): WorkbookOperation => ({
  op: 'add_pivot',
  sheetId: 'data',
  sourceRange: 'A1:D5',
  targetCell,
  rowFields: ['10'],
  values: [{ field: '11', agg: 'sum' }],
  ...(name ? { name } : {}),
})
const define = (name: string): WorkbookOperation => ({
  op: 'add_defined_name',
  name,
  ref: 'Data!$A$1:$A$3',
})
/** Opens a file that `ops` made, as the App reads it. */
async function fileWith(...ops: WorkbookOperation[]) {
  f = await editWorkbook(client, madeWorkbook())
  await run(...ops)
  const { bytes, parts } = await f.saved()
  f.dispose()
  f = await editWorkbook(client, bytes)
  // open-lazy-workbook.ts reads the definitions once the workbook is open
  for (const pivot of f.state.file.sheets[0]!.pivotTables)
    pivot.name = parsePivotDefinition(parts[pivot.path]!, parts[pivot.cachePath!]!).name
}
/** Runs each edit as the ribbon does; why the last one was refused, if it was. */
async function run(...ops: WorkbookOperation[]) {
  let refused = ''
  for (const op of ops) {
    const outcome = await f.runOps([op])
    refused = outcome.ok ? '' : (outcome.reason ?? 'refused')
  }
  return refused
}
const savedNames = async () =>
  Object.entries((await f.saved()).parts)
    .filter(([path]) => /^xl\/(tables|pivotTables)\/[^/]+\.xml$/.test(path))
    .map(([, xml]) => /\sname="([^"]+)"/.exec(xml)![1])
    .sort()

it('a table made in a file that has a Table1 gets the next free name, and the file saves', async () => {
  await fileWith(table('A1:A10', 'table1'), define('TABLE2'))
  await run(table('C1:D10'))
  expect(await savedNames()).toEqual(['Table3', 'table1'])
})

it('a PivotTable made in a file that has a Pivot1 gets the next free name, and the file saves', async () => {
  await fileWith(pivot('H1'))
  await run(pivot('M1'))
  expect(await savedNames()).toEqual(['Pivot1', 'Pivot2'])
})

it('Undo frees the name of a table, and the file saves after each step', async () => {
  await fileWith(table('A1:A10'))
  await run(table('C1:D10'))
  await f.command('univer.command.undo')
  expect((await f.saved()).result).toBe('unchanged')
  await f.command('univer.command.redo')
  expect(await savedNames()).toEqual(['Table1', 'Table2'])
  await f.command('univer.command.undo')
  await run(table('C1:C10'), table('D1:D10'))
  expect(await savedNames()).toEqual(['Table1', 'Table2', 'Table3'])
})

it('a copied sheet reads its added sparklines from its own cells', async () => {
  f = await editWorkbook(client, madeWorkbook())
  await run(
    { op: 'add_sparkline', sheetId: 'data', type: 'line', dataRange: 'B2:D2' },
    { op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' },
  )
  const { parts } = await f.saved()
  expect(parts['xl/worksheets/sheet1.xml']).toContain('$B$2:$D$2')
  expect(parts['xl/worksheets/sheet3.xml']).toContain('Copy!$B$2:$D$2')
})

it('Undo of a sheet copy frees its table names', async () => {
  f = await editWorkbook(client, madeWorkbook())
  await run(table('A1:A10', 'Sales'))
  await f.command('sheet.command.copy-sheet', { subUnitId: 'data' })
  await f.command('univer.command.undo')
  await run(table('C1:D10', 'Sales_2'))
  expect(await savedNames()).toEqual(['Sales', 'Sales_2'])
})

it("a copied sheet's table takes no name of a table made since", async () => {
  await fileWith(table('A1:A10'))
  await run({ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }, table('C1:D10', 'Table1_2'))
  expect(await savedNames()).toEqual(['Table1', 'Table1_2', 'Table1_3'])
})

it('a name of the user that is taken is refused where it is given', async () => {
  await fileWith(table('A1:A10', 'Sales'), define('Costs'), pivot('H1', 'Regions'))
  for (const [op, name] of [
    [table('C1:D10', 'SALES'), 'SALES'],
    [table('C1:D10', 'costs'), 'costs'],
    [pivot('M1', 'regions'), 'regions'],
    [define('sales'), 'sales'],
  ] as const)
    expect(await run(op)).toContain(name)
  const { handleDefinedNameAction } = namesProtection({
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    setMessage: () => {},
    setPendingEdits: () => {},
  } as never)
  expect(
    handleDefinedNameAction({ kind: 'add', name: 'Sales', ref: 'Data!$A$1' } as never),
  ).toContain('Sales')
  // a name of the file that the grid could not take is still in the file
  f.state.uninstalledDefinedNames.add({ name: 'Rates', formula: '1' } as never)
  expect(await run(define('rates'))).toContain('rates')
  f.state.uninstalledDefinedNames.clear()
  // PivotTables have a list of their own, as in Excel
  expect(await run(pivot('M1', 'Sales'))).toBe('')
  expect(await savedNames()).toEqual(['Regions', 'Sales', 'Sales'])
})
