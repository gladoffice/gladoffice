// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Sheets: a read range waits for its fonts, but not for a slow one.
import { afterEach, expect, it, vi } from 'vitest'
import { loadReadFonts } from '../src/web/range-fonts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('a font that never arrives holds a read range for 3 seconds at most', async () => {
  vi.useFakeTimers()
  const load = vi.fn(() => new Promise(() => {}))
  vi.stubGlobal('document', { fonts: { load } })
  let done = false
  const result = { cells: [{ value: '日本語' }] } as unknown as Parameters<typeof loadReadFonts>[0]
  void loadReadFonts(result, [], new Set()).then(() => (done = true))
  await vi.advanceTimersByTimeAsync(2900)
  expect(load).toHaveBeenCalled()
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(200)
  expect(done).toBe(true)
})
