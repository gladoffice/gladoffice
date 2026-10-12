// SPDX-License-Identifier: Apache-2.0
// GladOffice fonts load before the cells that name them paint (docs/spec/fonts.md, Sheets).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ensureFont = vi.fn(async (_family: string, _weight?: number, _text?: string) => {})
vi.mock('@gladoffice/fonts', () => ({
  HOSTED: { Pacifico: { slug: 'pacifico' }, Inter: { slug: 'inter' } },
  ensureFont: (family: string, weight?: number, text?: string) => ensureFont(family, weight, text),
}))

const { loadCellFonts, rangeFontUses } = await import('../src/renderer/gladoffice-fonts')

beforeEach(() => ensureFont.mockClear())

describe('GladOffice fonts in cells', () => {
  it('loads each GladOffice family once per weight, for the characters it draws', async () => {
    await loadCellFonts([
      { family: 'Pacifico', bold: false, text: 'abc' },
      { family: 'Pacifico', bold: false, text: 'cd' },
      { family: 'Pacifico', bold: true, text: 'Total' },
      { family: 'Calibri', bold: false, text: 'not ours' },
    ])
    expect(ensureFont.mock.calls).toEqual([
      ['Pacifico', 400, 'abcd'],
      ['Pacifico', 700, 'Total'],
    ])
  })

  it("reads a range's families from the cell styles and rich runs", () => {
    const styles = [
      { fontFamily: 'Calibri', bold: false },
      { fontFamily: 'Pacifico', bold: true },
    ]
    const uses = rangeFontUses(
      {
        cells: [
          { value: 'plain' },
          { value: 42, styleIndex: 1 },
          {
            value: 'ab',
            styleIndex: 0,
            rich: [
              { text: 'a', family: 'Inter', bold: false },
              { text: 'b', bold: true },
            ],
          },
        ],
      },
      styles,
    )
    expect(uses).toEqual([
      { family: 'Calibri', bold: false, text: 'plain' },
      { family: 'Pacifico', bold: true, text: '42' },
      { family: 'Inter', bold: false, text: 'a' },
      { family: 'Calibri', bold: true, text: 'b' },
    ])
  })
})
