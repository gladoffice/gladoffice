// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as workbookIo from '../src/renderer/univer-sync'
import { workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  vi.restoreAllMocks()
  fixtures.splice(0).forEach((fixture) => fixture.dispose())
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const chart = {
  op: 'add_chart',
  sheetId: 'data',
  chartType: 'column',
  dataRange: 'A1:B2',
  title: 'Chart',
  anchorCell: 'D1',
}
describe('deferred chart source reads', () => {
  for (const action of ['cancel', 'revoke', 'replace', 'manual', 'readonly', 'dispose'] as const)
    it(`checks ${action} after the actual chart preparation awaits its source read`, async () => {
      const f = workbookFixture()
      fixtures.push(f)
      await f.begin()
      const read = deferred<(string | number | boolean | null)[][]>()
      const io = vi.spyOn(workbookIo, 'readChartGridValues').mockReturnValueOnce(read.promise)
      const pending = f.execute({ summary: 'Insert chart', operations: [chart] })
      await expect.poll(() => io.mock.calls.length).toBe(1)
      let control: Promise<unknown> | undefined
      if (action === 'cancel')
        control = f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'canceled' })
      if (action === 'revoke') control = f.surface.setAccess({ generation: 2, available: false })
      if (action === 'replace')
        f.refs.lazyWorkbookRef.current = {
          ...f.state,
          editJournal: structuredClone(f.state.editJournal),
        }
      if (action === 'manual')
        f.workbook.getSheetBySheetId('data')!.getRange('F1').setValue('Manual')
      if (action === 'readonly') f.setEditable(false)
      if (action === 'dispose') f.surface.dispose()
      read.resolve([
        ['Label', 'Value'],
        ['First', 2],
      ])
      const result = await pending
      if (result.ok) {
        expect(result.value.execution.isError).toBe(true)
        expect(result.value.receipts).toEqual([])
      }
      expect(f.state.editJournal.visualAdds).toEqual([])
      await control
    })
})
