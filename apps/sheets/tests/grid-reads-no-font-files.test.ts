// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/quality.md, Budgets: Univer's renderer shapes no text by OpenType here, so loading
// it reads no installed font (patches/@univerjs%2Fengine-render).
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('the grid reads no installed font file where the browser lets the page see its fonts', async () => {
  const query = vi.fn(async () => ({ state: 'granted' }))
  const queryLocalFonts = vi.fn(async () => [])
  vi.stubGlobal('navigator', { ...navigator, userAgent: 'Chrome', permissions: { query } })
  vi.stubGlobal('queryLocalFonts', queryLocalFonts)
  await import('@univerjs/engine-render')
  await new Promise((resolve) => setTimeout(resolve))
  expect(queryLocalFonts).not.toHaveBeenCalled()
})
