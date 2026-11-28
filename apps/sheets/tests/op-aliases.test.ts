// SPDX-License-Identifier: Apache-2.0
// propose_operations reads op names as the CLI does (docs/spec/agent-editors.md, Op aliases
// and unknown fields): another casing is confirmed and applied as the DSL op it stands for.
import { afterEach, expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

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
