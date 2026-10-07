// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentFallbackFamily, loadValueFonts } from '../src/web/lazy-fonts'

afterEach(() => vi.unstubAllGlobals())
describe('on-demand document font subsets', () => {
  it('never requests CJK/Arabic fonts for a Latin-only workbook', async () => {
    const load = vi.fn(async () => [])
    vi.stubGlobal('document', { fonts: { load } })
    await loadValueFonts({ cells: [{ value: 'Revenue', formatted: '1,234.50' }] })
    expect(load).not.toHaveBeenCalled()
  })
  it('ignores unrendered original XML and binary media', async () => {
    const load = vi.fn(async () => [])
    vi.stubGlobal('document', { fonts: { load } })
    await loadValueFonts({
      text: 'Hello',
      anchor: { originalXml: '日本語 العربية' },
      base64: 'العربية',
    })
    expect(load).not.toHaveBeenCalled()
  })
  it('chooses script-compatible CJK and Arabic font families', () => {
    expect(documentFallbackFamily('日本語')).toBe('Noto Sans CJK GO')
    expect(documentFallbackFamily('العربية')).toBe('Noto Sans Arabic')
    expect(documentFallbackFamily('Résumé')).toBeUndefined()
  })
})
