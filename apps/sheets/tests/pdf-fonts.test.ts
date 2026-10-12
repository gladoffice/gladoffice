// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The faces Export PDF embeds for sheet fonts (src/web/pdf-fonts.ts, docs/spec/fonts.md).
import type { SfntResult } from '@gladoffice/fonts'
import { describe, expect, it, vi } from 'vitest'
import { fallbackFaces, pdfFaces } from '../src/web/pdf-fonts'

const style = (fontFamily: string, fontWeight = '400', fontStyle = 'normal') =>
  ({ fontFamily, fontWeight, fontStyle }) as CSSStyleDeclaration

/** A print page with one cell per [family, weight, text]. */
function page(cells: [string, string, string][]): HTMLElement {
  const root = document.body.appendChild(document.createElement('div'))
  for (const [family, weight, text] of cells) {
    const cell = root.appendChild(document.createElement('span'))
    cell.style.fontFamily = family
    cell.style.fontWeight = weight
    cell.textContent = text
  }
  return root
}

const bytes = (family: string) => new TextEncoder().encode(family)

describe('Export PDF faces', () => {
  it('maps sheet fonts to the metric-compatible faces the app ships, then Carlito', () => {
    const calibri = fallbackFaces(style('Calibri, sans-serif', '700'))
    expect(calibri[0]!.url).toMatch(/Carlito-Bold/)
    expect(calibri[0]!.bold).toBe(true)
    expect(fallbackFaces(style('"Times New Roman"'))[0]!.url).toMatch(/LiberationSerif-Regular/)
    expect(fallbackFaces(style('Arial', '400', 'italic'))[0]!.url).toMatch(/LiberationSans-Italic/)
    expect(fallbackFaces(style('Cambria'))[0]!.url).toMatch(/Caladea-Regular/)
    expect(fallbackFaces(style('"Courier New"'))[0]!.url).toMatch(/LiberationMono/)
    // an unknown font: Carlito first, as Excel's default sans
    expect(fallbackFaces(style('Wingdings'))[0]!.url).toMatch(/Carlito-Regular/)
    // no bundled CJK file: CJK text comes from the GladOffice Noto families
    expect(fallbackFaces(style('SimSun')).some((face) => /NotoSans/.test(face.url))).toBe(false)
  })

  it('a PDF export writes GladOffice-font text as real text in that font', async () => {
    const bytesOf = vi.fn(
      async (family: string, weight: number, text: string): Promise<SfntResult> =>
        family === 'Pacifico'
          ? { ok: true, faces: [{ bytes: bytes(`${family} ${weight}`), text }] }
          : { ok: false, reason: 'unavailable' },
    )
    const faces = await pdfFaces(
      [
        page([
          ['Pacifico, Calibri, sans-serif', '400', 'Total'],
          ['Pacifico', '700', 'Sum'],
        ]),
      ],
      'en',
      bytesOf,
    )
    // each weight is asked for with the characters drawn in it
    expect(bytesOf).toHaveBeenCalledWith('Pacifico', 400, 'Total')
    expect(bytesOf).toHaveBeenCalledWith('Pacifico', 700, 'Sum')
    const regular = faces.choose(style('Pacifico, Calibri, sans-serif'))
    // the GladOffice subset first, the metric-compatible faces after it
    expect(regular[0]).toMatchObject({ bold: false, italic: false })
    expect(regular[1]!.url).toMatch(/Carlito-Regular/)
    const bold = faces.choose(style('Pacifico', '700'))
    expect(bold[0]!.bold).toBe(true)
    expect(bold[0]!.url).not.toBe(regular[0]!.url)
    expect(faces.substituted).toEqual([])
  })

  it("an export without a font's bytes names the font in its notice", async () => {
    const bytesOf = async (family: string): Promise<SfntResult> =>
      family === 'Inter'
        ? { ok: true, faces: [{ bytes: bytes(family), text: 'x' }] }
        : { ok: false, reason: family === 'Locked' ? 'restricted-license' : 'unavailable' }
    const faces = await pdfFaces(
      [
        page([
          ['Wingdings', '400', 'a'],
          ['Locked', '400', 'b'],
          ['Wingdings', '700', 'c'],
          ['Inter', '400', 'x'],
          // the app's own metric faces and generic families are never "missing"
          ['Carlito', '400', 'd'],
          ['sans-serif', '400', 'e'],
        ]),
      ],
      'en',
      bytesOf,
    )
    expect(faces.substituted).toEqual(['Wingdings', 'Locked'])
  })

  it('an export does not name a font drawn in its metric-compatible face', async () => {
    const bytesOf = async (): Promise<SfntResult> => ({ ok: false, reason: 'unavailable' })
    const faces = await pdfFaces(
      [
        page([
          ['Calibri', '400', 'a'],
          ['Cambria', '700', 'b'],
          ['Arial', '400', 'c'],
          ['"Times New Roman"', '400', 'd'],
          ['"Courier New"', '400', 'e'],
          ['Verdana', '400', 'f'],
          ['Aptos', '400', 'g'],
        ]),
      ],
      'en',
      bytesOf,
    )
    // Carlito, Caladea and Liberation keep the layout; Verdana and Aptos only look alike
    expect(faces.substituted).toEqual(['Verdana', 'Aptos'])
  })

  it('CJK text falls back to the GladOffice Noto families, the UI language first', async () => {
    const asked: string[] = []
    const bytesOf = async (family: string, _weight: number, text: string): Promise<SfntResult> => {
      asked.push(`${family}:${text}`)
      // the first family draws the Han characters, Korean has its own
      const drawn = family === 'Noto Sans KR' ? text : text.replace(/[가-힣]/g, '')
      return family.startsWith('Noto Sans')
        ? { ok: true, faces: [{ bytes: bytes(family), text: drawn }] }
        : { ok: false, reason: 'unavailable' }
    }
    const faces = await pdfFaces([page([['Calibri', '400', '销售 한국 Q1']])], 'ja', bytesOf)
    // each family is asked only for the characters the ones before it left
    expect(asked.filter((entry) => entry.startsWith('Noto'))).toEqual([
      'Noto Sans JP:销售한국',
      'Noto Sans SC:한국',
      'Noto Sans TC:한국',
      'Noto Sans KR:한국',
    ])
    const chain = faces.choose(style('Calibri'))
    expect(chain.length).toBeGreaterThan(3)
    expect(chain.at(-1)!.bold).toBe(false)
  })
})
