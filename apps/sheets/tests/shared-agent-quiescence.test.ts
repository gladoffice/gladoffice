// SPDX-License-Identifier: Apache-2.0
import { ICommandService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'
import { recordSetRangeValues } from '../src/renderer/edit-journal'
import { handleSave, type SaveContext } from '../src/renderer/save-actions'
import {
  clearLazyState,
  ensureLazyRangeLoaded,
  preloadEntireWorkbook,
  restoreVisualJournal,
} from '../src/renderer/univer-sync'
import { reserveSheetsMutations } from '../src/renderer/ai/shared-agent-mutation-authority'
import { workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true) => {
  const f = workbookFixture(full, true)
  fixtures.push(f)
  return f
}
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.dispose())
  vi.unstubAllGlobals()
})
const reserve = (f: ReturnType<typeof fixture>) =>
  reserveSheetsMutations({
    commands: f.runtime.univer.__getInjector().get(ICommandService),
    journal: f.state.editJournal,
    unitId: f.workbook.getId(),
    mutations: [],
    isCurrent: () => f.refs.lazyWorkbookRef.current === f.state,
    assertCurrent() {},
  })
const saveContext = (f: ReturnType<typeof fixture>): SaveContext => ({
  univerRef: { current: null },
  lazyWorkbookRef: f.refs.lazyWorkbookRef,
  setMessage() {},
  openLazyWorkbook() {},
  stashViewRestore() {},
})
it.each(['save', 'recovery'] as const)(
  'keeps a held source reservation out of %s capture, then permits the unchanged policy',
  async (mode) => {
    const f = fixture()
    recordSetRangeValues(f.state.editJournal, 'data', { 0: { 0: { v: 8 } } })
    const save = vi.fn().mockResolvedValue({ canceled: true, ok: true })
    vi.stubGlobal('window', {
      gladofficeWeb: { snapshots: true },
      desktopApi: { saveWorkbookEdits: save, writeWorkbookRecovery: save },
    })
    const lease = reserve(f)
    expect((await handleSave(saveContext(f), mode)).ok).toBe(false)
    expect(save).not.toHaveBeenCalled()
    lease.release()
    await handleSave(saveContext(f), mode)
    expect(save).toHaveBeenCalledOnce()
  },
)
it('cannot acquire a source reservation while a real save operation awaits its writer', async () => {
  const f = fixture()
  recordSetRangeValues(f.state.editJournal, 'data', { 0: { 0: { v: 8 } } })
  let release!: () => void
  const save = vi.fn(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ canceled: true })
      }),
  )
  vi.stubGlobal('window', {
    gladofficeWeb: { snapshots: true },
    desktopApi: { saveWorkbookEdits: save },
  })
  const pending = handleSave(saveContext(f), 'save')
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(() => reserve(f)).toThrow(/busy/)
  release()
  await pending
  reserve(f).release()
})
it('blocks lazy load, preload, clearing and visual-store restoration before mutation under reservation', async () => {
  const f = fixture(false)
  f.state.loadedRanges.clear()
  const read = vi.fn()
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange: read } })
  const lease = reserve(f)
  const range = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  expect(
    await ensureLazyRangeLoaded(
      f.runtime,
      f.refs.lazyWorkbookRef,
      f.workbook.getSheetBySheetId('data')!,
      range,
      () => {},
    ),
  ).toBe(false)
  await preloadEntireWorkbook(f.runtime, f.refs.lazyWorkbookRef, () => {})
  expect(read).not.toHaveBeenCalled()
  expect(f.state.flags.preloadRunning).toBe(false)
  expect(() => clearLazyState(f.state)).toThrow(/reserved/)
  expect(() =>
    restoreVisualJournal(f.state, 'visual', undefined, {
      add: undefined,
      edit: undefined,
      chartEdit: undefined,
    }),
  ).toThrow(/reserved/)
  lease.release()
  expect(() => clearLazyState(f.state)).not.toThrow()
})
