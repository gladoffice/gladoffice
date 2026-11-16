// SPDX-License-Identifier: Apache-2.0
// An export asked for while the workbook is still loading in full waits for the load
// and then runs (docs/spec/editors/spreadsheet.md, Sheets output): before, it refused
// with a status that the "Workbook fully loaded" message replaced at once, so nothing
// visible happened.
import { afterEach, expect, it, vi } from 'vitest'
import { afterFullLoad } from '../src/renderer/after-full-load'

afterEach(() => vi.useRealTimers())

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
