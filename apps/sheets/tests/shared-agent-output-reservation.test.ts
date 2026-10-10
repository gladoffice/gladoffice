// SPDX-License-Identifier: Apache-2.0
// EditorHandle.reserveAgentOutput for a workbook opened as an AI output: a real
// lock on Univer commands, the journal and every save/load authority.
import { ICommandService } from '@univerjs/core'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import { afterEach, expect, it } from 'vitest'
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'
import { recordSetRangeValues } from '../src/renderer/edit-journal'
import { beginSheetsSourceActivity } from '../src/renderer/ai/shared-agent-source-activity'
import { createSheetsAgentBinding } from '../src/renderer/ai/shared-agent-binding'
import { workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
let canStart = true
const fixture = () => {
  const f = workbookFixture(true, false, undefined, undefined, undefined, () => canStart)
  fixtures.push(f)
  return f
}
afterEach(() => {
  canStart = true
  fixtures.splice(0).forEach((f) => f.dispose())
})
const held = (reply: Reply<EditorOutputReservation> | undefined) => {
  expect(reply).toMatchObject({ ok: true })
  if (!reply?.ok) throw new Error('Expected a reservation')
  return reply.value
}
const setA1 = (f: ReturnType<typeof fixture>, value: string) =>
  f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .syncExecuteCommand(SetRangeValuesCommand.id, {
      unitId: 'wb',
      subUnitId: 'data',
      range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
      value: { 0: { 0: { v: value } } },
    })
const a1 = (f: ReturnType<typeof fixture>) =>
  f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()

it('Sheets output reservation blocks commands, journal writes, saves and loading until release', () => {
  const f = fixture()
  const lock = held(f.surface.reserveOutput?.())
  expect(setA1(f, 'Manual')).toBe(false)
  expect(a1(f)).toBe(2)
  expect(() =>
    recordSetRangeValues(f.state.editJournal, 'data', { 0: { 0: { v: 'Direct' } } }),
  ).toThrow(/reserved/)
  // Save, recovery capture, close-save and lazy loading all start source activity.
  expect(beginSheetsSourceActivity(f.state.editJournal)).toBeNull()
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  lock.release()
  lock.release()
  const activity = beginSheetsSourceActivity(f.state.editJournal)
  expect(activity).toBeTypeOf('function')
  activity!()
  expect(setA1(f, 'Manual')).toBe(true)
  expect(a1(f)).toBe('Manual')
})

it('Sheets output reservation is acquired only when quiescent and unedited', () => {
  const f = fixture()
  f.state.flags.preloadRunning = true
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  f.state.flags.preloadRunning = false
  f.state.recalc.running = true
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  f.state.recalc.running = false
  canStart = false
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  canStart = true
  const saving = beginSheetsSourceActivity(f.state.editJournal)!
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
  saving()
  held(f.surface.reserveOutput?.()).release()
  // An edit whose dirty report may not have reached the shell yet still refuses.
  expect(setA1(f, 'Edited')).toBe(true)
  expect(f.surface.reserveOutput?.()).toMatchObject({ ok: false, code: 'conflict' })
})

it('Sheets output reservation is released when the controller is disposed', () => {
  const f = fixture()
  held(f.surface.reserveOutput?.())
  f.host.dispose()
  expect(beginSheetsSourceActivity(f.state.editJournal)).toBeTypeOf('function')
  expect(setA1(f, 'After')).toBe(true)
})

it('Sheets binding forwards output reservations and releases them on dispose', () => {
  const f = fixture()
  const binding = createSheetsAgentBinding('tab')
  expect(binding.reserveOutput()).toMatchObject({ ok: false, code: 'stale' })
  binding.register(f.surface)
  const lock = held(binding.reserveOutput())
  expect(setA1(f, 'Blocked')).toBe(false)
  binding.dispose()
  expect(setA1(f, 'Open')).toBe(true)
  lock.release()
  expect(binding.reserveOutput()).toMatchObject({ ok: false, code: 'disposed' })
})
