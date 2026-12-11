// SPDX-License-Identifier: Apache-2.0
// propose_operations reads op names as the CLI does (docs/spec/agent-editors.md, Op aliases
// and unknown fields): another casing is confirmed and applied as the DSL op it stands for.
import { afterEach, expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'
import { sheetOperationsForEngine } from '../src/renderer/ai/op-aliases'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

it('the in-app sheets apply accepts the same aliases', async () => {
  const f = workbookFixture()
  fixtures.push(f)
  await f.begin()
  const notice = value(
    await f.surface.assess!({
      runId: 'run',
      call: {
        id: 'call',
        name: 'propose_operations',
        input: { summary: 'Edit', operations: [{ op: 'delete_sheet', sheetId: 'total' }] },
      },
    }),
  )
  expect(notice).toEqual({ kind: 'delete-sheets', count: 1 })
  const result = value(
    await f.execute({
      summary: 'Edit',
      operations: [
        { op: 'set_cell', sheetId: 'data', address: 'B1', value: 'legacy edit' },
        { op: 'setCell', sheetId: 'data', address: 'C1', value: 'canonical edit' },
      ],
    }),
  )
  expect(result.isError).not.toBe(true)
  const sheet = f.workbook.getSheetBySheetId('data')!
  expect(sheet.getRange('B1:C1').getValues()).toEqual([['legacy edit', 'canonical edit']])
  await f.end()
})

// docs/spec/sheets-agent.md, Pivot cells, sheet references and op errors: the same core as the CLI
it('the in-app sheets apply resolves sheet-qualified ranges as the CLI does', async () => {
  const sheets = [
    { id: 'data', name: 'Data' },
    { id: 'total', name: 'Total sheet' },
  ]
  expect(
    sheetOperationsForEngine(
      [
        { op: 'addPivot', sourceRange: 'Data!A1:B3', targetCell: 'D1', rowFields: 'a', values: [] },
        {
          op: 'setDataValidation',
          sheetId: 'data',
          range: 'C1:C9',
          validation: { kind: 'listRef', range: 'Total sheet!A1:A2' },
        },
      ],
      sheets,
    ),
  ).toEqual([
    expect.objectContaining({ op: 'add_pivot', sheetId: 'data', sourceRange: 'A1:B3' }),
    expect.objectContaining({
      op: 'set_data_validation',
      validation: { kind: 'listRef', range: "'Total sheet'!A1:A2" },
    }),
  ])

  const f = workbookFixture()
  fixtures.push(f)
  await f.begin()
  const result = value(
    await f.execute({
      summary: 'List',
      operations: [
        {
          op: 'setDataValidation',
          sheetId: 'data',
          range: 'C1:C9',
          validation: { kind: 'listRef', range: 'Totl!A1:A2' },
        },
      ],
    }),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toContain('operations[0] (setDataValidation)')
  expect(result.output).toContain('sheet not found: Totl (did you mean "Total"?)')
  await f.end()
})
