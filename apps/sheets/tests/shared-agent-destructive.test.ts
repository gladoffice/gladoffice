// SPDX-License-Identifier: Apache-2.0
// propose_operations batches the dock confirms first (docs/spec/ai.md, Confirming
// destructive actions); assessing reads the workbook and changes nothing.
import { afterEach, expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
function setup() {
  const f = workbookFixture()
  fixtures.push(f)
  const assess = async (operations: Record<string, unknown>[]) =>
    value(
      await f.surface.assess!({
        runId: 'run',
        call: {
          id: 'call',
          name: 'propose_operations',
          input: { summary: 'Edit', operations },
        },
      }),
    )
  return { f, assess }
}

it('Sheets marks deleting a sheet, many rows or a large range for the dock to confirm', async () => {
  const { f, assess } = setup()
  await f.begin()
  expect(await assess([{ op: 'delete_sheet', sheetId: 'total' }])).toEqual({
    kind: 'delete-sheets',
    count: 1,
  })
  expect(await assess([{ op: 'delete_rows', sheetId: 'data', row: 1, count: 12 }])).toEqual({
    kind: 'delete-rows',
    count: 12,
  })
  expect(await assess([{ op: 'delete_cols', sheetId: 'data', column: 'A', count: 10 }])).toEqual({
    kind: 'delete-columns',
    count: 10,
  })
  expect(await assess([{ op: 'clear_range', sheetId: 'data', range: 'A1:J10' }])).toEqual({
    kind: 'delete-cells',
    count: 100,
  })
  // small deletions and new cells are not asked about
  expect(await assess([{ op: 'delete_rows', sheetId: 'data', row: 1, count: 2 }])).toBeNull()
  expect(await assess([{ op: 'clear_range', sheetId: 'data', range: 'A1:B3' }])).toBeNull()
  expect(
    await assess([{ op: 'set_range', sheetId: 'data', start: 'C1', values: [[1, 2, 3]] }]),
  ).toBeNull()
  expect(f.workbook.getSheetBySheetId('total')).toBeTruthy()
  await f.end()
})

it('Sheets marks overwriting many cells that have content and leaves them unchanged', async () => {
  const { f, assess } = setup()
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1:A12').setValues(Array.from({ length: 12 }, (_, row) => [{ v: row + 1 }]))
  await f.begin()
  const values = Array.from({ length: 12 }, () => [0])
  expect(await assess([{ op: 'set_range', sheetId: 'data', start: 'A1', values }])).toEqual({
    kind: 'overwrite-cells',
    count: 12,
  })
  expect(
    await assess([{ op: 'fill_range', sheetId: 'data', source: 'B1', target: 'A1:A12' }]),
  ).toEqual({ kind: 'overwrite-cells', count: 12 })
  // a fix of one cell with content is not asked about
  expect(await assess([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 5 }])).toBeNull()
  expect(sheet.getRange('A12').getValue()).toBe(12)
  await f.end()
})

// AI evaluation 2026-11-05 (T14): the model froze 18 links to the monthly sheets before
// the gated sheet deletion, and Deny left them frozen
it('freezing many formulas to values is asked about before anything changes', async () => {
  const { f, assess } = setup()
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1:A12').setValues(Array.from({ length: 12 }, (_, row) => [{ v: row + 1 }]))
  sheet.getRange('B1:B12').setValues(Array.from({ length: 12 }, (_, row) => [{ f: `=A${row + 1}*2` }]))
  await f.begin()
  expect(await assess([{ op: 'convert_to_values', sheetId: 'data', range: 'A1:B12' }])).toEqual({
    kind: 'overwrite-cells',
    count: 12,
  })
  // a few formulas, or plain values, are not
  expect(await assess([{ op: 'convert_to_values', sheetId: 'data', range: 'B1:B3' }])).toBeNull()
  expect(await assess([{ op: 'convert_to_values', sheetId: 'data', range: 'A1:A12' }])).toBeNull()
  expect(sheet.getRange('B12').getFormula()).toBe('=A12*2')
  await f.end()
})

it('a batch that would be refused is not asked about', async () => {
  const { f, assess } = setup()
  await f.begin()
  // a PivotTable reads its source from Data: deleting rows there is refused on apply
  ;(f.state as { pivotDefinitions: Map<string, unknown> }).pivotDefinitions.set(
    'xl/pivotTables/pivotTable1.xml',
    { sourceSheet: 'Data' },
  )
  expect(await assess([{ op: 'delete_rows', sheetId: 'data', row: 1, count: 12 }])).toBeNull()
  // invalid DSL is refused too
  expect(await assess([{ op: 'delete_rows', sheetId: 'data', row: 0, count: 12 }])).toBeNull()
  // the same deletion elsewhere is still asked about
  expect(await assess([{ op: 'delete_rows', sheetId: 'total', row: 2, count: 12 }])).toEqual({
    kind: 'delete-rows',
    count: 12,
  })
  // and nothing changed
  expect(f.state.editJournal.structuralOps.size).toBe(0)
  await f.end()
})
