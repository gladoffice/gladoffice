// SPDX-License-Identifier: Apache-2.0
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): Sheets lists the cells' fonts.
import { expect, it, vi } from 'vitest'

const loadCellFonts = vi.fn(async () => {})
vi.mock('../src/renderer/gladoffice-fonts', async (original) => ({
  ...(await original<object>()),
  loadCellFonts,
}))

const { loadReadFonts } = await import('../src/web/range-fonts')

it('Sheets lists only the fonts its cells use, not every style the workbook carries', async () => {
  // an Excel file carries styles no cell uses (Yu Gothic, MS PGothic…)
  const styles = [
    { fontFamily: 'Calibri', bold: false },
    { fontFamily: 'Yu Gothic', bold: false },
    { fontFamily: 'Nowhere Sans', bold: true },
  ]
  const result = {
    cells: [
      { row: 0, column: 0, value: 'a', styleIndex: 0 },
      { row: 0, column: 1, value: 'b', styleIndex: 2 },
      { row: 0, column: 2, value: 'c', rich: [{ text: 'c', bold: false, family: 'Rich Serif' }] },
    ],
  } as unknown as Parameters<typeof loadReadFonts>[0]
  const read = async () => {
    const families = new Set<string>()
    await loadReadFonts(result, styles as Parameters<typeof loadReadFonts>[1], families)
    return families
  }
  expect(await read()).toEqual(new Set(['Calibri', 'Nowhere Sans', 'Rich Serif']))
  // a font that will not load still counts as used
  loadCellFonts.mockRejectedValueOnce(new Error('offline'))
  expect(await read()).toContain('Nowhere Sans')
})
