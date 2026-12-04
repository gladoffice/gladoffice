// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md (the picker's search): the names-first code loads on use; a failed load
// (offline before it was cached, an aborted chunk) leaves the search in popularity order
import { describe, expect, it, vi } from 'vitest'

let fail = true
vi.mock('@gladoffice/i18n/search-rank', async (original) => {
  if (fail) throw new Error('Failed to fetch dynamically imported module')
  return original()
})

describe('a failed load of the names-first code', () => {
  it('keeps the popularity order and is tried again on the next search', async () => {
    const { FONT_CATALOG, fontRankReady, loadFontRank, searchFonts } =
      await import('../src/catalog')
    const popularity = FONT_CATALOG.filter((font) => font.f.toLowerCase().includes('noto sans'))
    expect(popularity[0]!.f).not.toBe('Noto Sans')
    expect(await loadFontRank()).toBe(false)
    expect(fontRankReady()).toBe(false)
    expect(searchFonts('noto sans', 'all')).toEqual(popularity)
    fail = false
    vi.resetModules()
    expect(await loadFontRank()).toBe(true)
    expect(searchFonts('noto sans', 'all')[0]!.f).toBe('Noto Sans')
  })
})
