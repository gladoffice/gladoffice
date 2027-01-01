// SPDX-License-Identifier: Apache-2.0
// An export asked for while the workbook is still loading in full waits for the load
// and then runs (docs/spec/editors/spreadsheet.md, Sheets output): before, it refused
// with a status that the "Workbook fully loaded" message replaced at once, so nothing
// visible happened.
import { afterEach, expect, it, vi } from 'vitest'
import { afterFullLoad } from '../src/renderer/after-full-load'
import { createEditJournal } from '../src/renderer/edit-journal'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const workbook = (flags: { preloadComplete: boolean; preloadRunning: boolean }) =>
  ({ current: { flags } }) as never as Parameters<typeof afterFullLoad>[0]['lazyWorkbookRef']

it('an export during the full load says it waits, then runs once the load ends', async () => {
  vi.useFakeTimers()
  const flags = { preloadComplete: false, preloadRunning: true }
  const messages: string[] = []
  const run = vi.fn(async () => true)
  const done = afterFullLoad(
    { lazyWorkbookRef: workbook(flags), setMessage: (m) => void messages.push(m) },
    'waiting',
    run,
  )
  await vi.advanceTimersByTimeAsync(1000)
  expect(messages).toEqual(['waiting'])
  expect(run).not.toHaveBeenCalled()
  flags.preloadComplete = true
  flags.preloadRunning = false
  await vi.advanceTimersByTimeAsync(1000)
  expect(run).toHaveBeenCalledOnce()
  await done
})

it('an export with no full load running runs at once (and refuses with its own message)', async () => {
  const run = vi.fn(async () => false)
  const setMessage = vi.fn()
  const ref = workbook({ preloadComplete: false, preloadRunning: false })
  await afterFullLoad({ lazyWorkbookRef: ref, setMessage }, 'waiting', run)
  expect(run).toHaveBeenCalledOnce()
  expect(setMessage).not.toHaveBeenCalled()
  await afterFullLoad({ lazyWorkbookRef: { current: null }, setMessage }, 'waiting', run)
  expect(run).toHaveBeenCalledTimes(2)
})

it('a workbook replaced during the wait drops the export', async () => {
  vi.useFakeTimers()
  const ref = workbook({ preloadComplete: false, preloadRunning: true })
  const run = vi.fn(async () => true)
  const done = afterFullLoad({ lazyWorkbookRef: ref, setMessage: () => {} }, 'waiting', run)
  ref.current = null
  await vi.advanceTimersByTimeAsync(1000)
  await done
  expect(run).not.toHaveBeenCalled()
})

it.each([
  ['the reason', new Error('The file is gone.'), 'The file is gone.'],
  ['a text of ours without one', 'no reason', 'Unable to read the range.'],
])('a whole-workbook load that fails says so: %s', async (_, failure, message) => {
  const sheets = [{ id: 'a', rowCount: 3, columnCount: 3 }]
  const file = { sessionId: 's', sheets, definedNames: [] }
  const flags = { preloadComplete: false, preloadRunning: false }
  const state = { file, flags, editJournal: createEditJournal() }
  const ref = { current: state } as never as Parameters<typeof preloadEntireWorkbook>[1]
  const workbook = { getSheetBySheetId: () => ({ getMaxRows: () => 3, getMaxColumns: () => 3 }) }
  const runtime = { univerAPI: { getActiveWorkbook: () => workbook } } as never
  const readWorkbookRange = vi.fn().mockRejectedValue(failure)
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange } })
  const setMessage = vi.fn()
  await preloadEntireWorkbook(runtime, ref, setMessage)
  expect(setMessage.mock.calls).toEqual([[message]])
  expect(state.flags).toMatchObject({ preloadComplete: false, preloadRunning: false })

  // another workbook opened meanwhile has the status line
  readWorkbookRange.mockImplementation(async () => {
    ref.current = null
    throw failure
  })
  await preloadEntireWorkbook(runtime, ref, setMessage)
  expect(setMessage).toHaveBeenCalledOnce()
})
