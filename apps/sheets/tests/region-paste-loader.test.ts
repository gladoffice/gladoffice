// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, First open: a paste waits for its reader.
import { expect, it, vi } from 'vitest'
import { installRegionPaste } from '../src/renderer/region-paste'
import { provideRegionPaste } from '../src/renderer/region-paste-loader'
import type { UniverRuntime } from '../src/renderer/univer-state'

vi.mock('../src/renderer/region-paste', () => ({
  installRegionPaste: vi.fn(),
  quotedTable: () => undefined,
}))

it('a paste whose reader cannot load says so and pastes nothing; the next one tries again', async () => {
  const pasted = vi.fn(async () => true)
  const clipboard = { _pasteExternal: pasted, _pastePlainText: pasted }
  const runtime = { univer: { __getInjector: () => ({ get: () => clipboard }) } }
  const setMessage = vi.fn()
  provideRegionPaste(runtime as unknown as UniverRuntime, () => false, setMessage)
  const paste = clipboard._pastePlainText as (text: string) => Promise<boolean>

  vi.mocked(installRegionPaste).mockImplementationOnce(() => {
    throw new Error('offline')
  })
  expect(await paste('1.234')).toBe(false)
  expect(setMessage).toHaveBeenCalledWith('offline')
  expect(pasted).not.toHaveBeenCalled()

  expect(await paste('1.234')).toBe(true)
  expect(await paste('1.234')).toBe(true)
  expect(pasted).toHaveBeenCalledTimes(2)
  // read once, not once a paste
  expect(installRegionPaste).toHaveBeenCalledTimes(2)
})
