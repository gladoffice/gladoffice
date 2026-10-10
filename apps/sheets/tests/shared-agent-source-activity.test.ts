// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { createEditJournal } from '../src/renderer/edit-journal'
import {
  beginSheetsSourceActivity,
  reserveSheetsSourceActivity,
  sheetsSourceReserved,
} from '../src/renderer/ai/shared-agent-source-activity'
it('serializes source activity and reservation without changing unreserved work', () => {
  const journal = createEditJournal()
  const done = beginSheetsSourceActivity(journal)!
  expect(() => reserveSheetsSourceActivity(journal)).toThrow(/busy/)
  done()
  done()
  const release = reserveSheetsSourceActivity(journal)
  expect(sheetsSourceReserved(journal)).toBe(true)
  expect(beginSheetsSourceActivity(journal)).toBeNull()
  release()
  release()
  expect(sheetsSourceReserved(journal)).toBe(false)
  expect(beginSheetsSourceActivity(journal)).toBeTypeOf('function')
})

it('defers destructive teardown once until reservation release without blocking the event loop', async () => {
  const { afterSheetsSourceReservation } =
    await import('../src/renderer/ai/shared-agent-source-activity')
  const journal = createEditJournal()
  const release = reserveSheetsSourceActivity(journal)
  let disposed = 0
  afterSheetsSourceReservation(journal, () => {
    disposed++
  })
  expect(disposed).toBe(0)
  release()
  release()
  expect(disposed).toBe(0)
  await Promise.resolve()
  expect(disposed).toBe(1)
})
