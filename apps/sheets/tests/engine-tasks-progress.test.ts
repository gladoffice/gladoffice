// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Off the page: the save plan in the engine worker keeps
// the shell's capture timeout alive while it runs.
import { expect, it, vi } from 'vitest'

// the plan of a large worksheet: an array-formula scan, then its rows read
vi.mock('../src/web/archive-source', () => ({
  browserEntrySource: async (
    client: {
      arrayRanges: (bytes: Uint8Array, name: string) => Promise<unknown>
      readSheetRows: (bytes: Uint8Array, name: string, rows: number[]) => Promise<unknown>
    },
    bytes: Uint8Array,
  ) => {
    await client.arrayRanges(bytes, 'xl/worksheets/sheet1.xml')
    await client.readSheetRows(bytes, 'xl/worksheets/sheet1.xml', [0])
    return {}
  },
  applyBrowserPlan: async (
    client: { saveArchive: (bytes: Uint8Array, changes: unknown) => Promise<Uint8Array> },
    bytes: Uint8Array,
  ) => client.saveArchive(bytes, {}),
}))
vi.mock('../src/web/save-plan', () => ({ planWorkbookChanges: async () => ({}) }))

it('each finished save step and each engine call of the plan restart the shell capture timeout', async () => {
  const { sheetsTasks } = await import('../src/web/engine-tasks')
  const events: string[] = []
  const context = {
    call: (command: string) => {
      events.push(command)
      return command === 'saveArchive' ? new Uint8Array([1]) : []
    },
    progress: () => events.push('progress'),
  }
  await sheetsTasks.planSave(
    context as never,
    new Uint8Array([0]),
    [],
    {} as never,
    true,
    'M/d/yyyy',
  )
  // a progress after every engine call, and after each of the plan's three steps
  expect(events).toEqual([
    'arrayRanges',
    'progress',
    'readSheetRows',
    'progress',
    'progress',
    'progress',
    'saveArchive',
    'progress',
    'progress',
  ])
})
