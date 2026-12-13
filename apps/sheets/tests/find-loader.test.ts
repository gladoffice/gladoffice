// SPDX-License-Identifier: Apache-2.0
// Find and Replace loads on its first use (editors/spreadsheet.md, First open): a request made
// while the code loads waits for it, the code installs once, and a failed load says so.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const feature = vi.hoisted(() => ({ installFind: vi.fn() }))
vi.mock('../src/renderer/find-feature', () => feature)

import { closeFind, loadedFindService, openFind, provideFind } from '../src/renderer/find-loader'
import type { UniverRuntime } from '../src/renderer/univer-state'

function fakeRuntime() {
  const executeCommand = vi.fn(async (_id: string) => true)
  return { runtime: { univerAPI: { executeCommand } } as unknown as UniverRuntime, executeCommand }
}

const deps = () => ({
  lazyWorkbookRef: { current: null },
  setMessage: vi.fn(),
  setFindReplaceService: vi.fn(),
})

describe('Find and Replace loader', () => {
  beforeEach(() => feature.installFind.mockReset())

  it('Find opens on the first request, before its code has loaded', async () => {
    let finish!: () => void
    const close = vi.fn()
    feature.installFind.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve({ service: {}, close, dispose: vi.fn() }))),
    )
    const { runtime, executeCommand } = fakeRuntime()
    provideFind(runtime, deps())
    const setMessage = vi.fn()
    openFind(runtime, 'find', setMessage)
    openFind(runtime, 'replace', setMessage)
    await Promise.resolve()
    expect(executeCommand).not.toHaveBeenCalled()
    finish()
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(2))
    expect(executeCommand.mock.calls.map(([id]) => id as unknown)).toEqual([
      'ui.operation.open-find-dialog',
      'ui.operation.open-replace-dialog',
    ])
    expect(feature.installFind).toHaveBeenCalledTimes(1)
    expect(loadedFindService(runtime)).toBeDefined()
    closeFind(runtime)
    expect(close).toHaveBeenCalledTimes(1)
    expect(setMessage).not.toHaveBeenCalled()
  })

  it('a failed load says so and the next request tries again', async () => {
    feature.installFind.mockRejectedValueOnce(new Error('offline'))
    feature.installFind.mockResolvedValueOnce({ service: {}, close: vi.fn(), dispose: vi.fn() })
    const { runtime, executeCommand } = fakeRuntime()
    provideFind(runtime, deps())
    const setMessage = vi.fn()
    openFind(runtime, 'find', setMessage)
    await vi.waitFor(() => expect(setMessage).toHaveBeenCalledWith('offline'))
    expect(executeCommand).not.toHaveBeenCalled()
    openFind(runtime, 'find', setMessage)
    await vi.waitFor(() => expect(executeCommand).toHaveBeenCalledTimes(1))
  })

  it('a load that fails after the sheet closed says nothing', async () => {
    feature.installFind.mockRejectedValueOnce(new Error('offline'))
    const { runtime } = fakeRuntime()
    const stop = provideFind(runtime, deps())
    const setMessage = vi.fn()
    openFind(runtime, 'find', setMessage)
    stop()
    await vi.waitFor(() => expect(feature.installFind).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(setMessage).not.toHaveBeenCalled()
  })

  it('a loaded Find is disposed with its workbook view, also when it loads after', async () => {
    let finish!: () => void
    const dispose = vi.fn()
    feature.installFind.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve({ service: {}, close: vi.fn(), dispose }))),
    )
    const { runtime, executeCommand } = fakeRuntime()
    const stop = provideFind(runtime, deps())
    openFind(runtime, 'find', vi.fn())
    stop()
    finish()
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(executeCommand).not.toHaveBeenCalled()
    expect(loadedFindService(runtime)).toBeUndefined()
  })
})
