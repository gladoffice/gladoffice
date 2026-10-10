// SPDX-License-Identifier: Apache-2.0
// The faces Export PDF embeds for sheet fonts (src/web/pdf-fonts.ts).
import { describe, expect, it } from 'vitest'
import { chooseFaces } from '../src/web/pdf-fonts'

const style = (fontFamily: string, fontWeight = '400', fontStyle = 'normal') =>
  ({ fontFamily, fontWeight, fontStyle }) as CSSStyleDeclaration

describe('Export PDF faces', () => {
  it('maps sheet fonts to the faces the app ships, then Carlito and CJK', () => {
    const calibri = chooseFaces(style('Calibri, sans-serif', '700'))
    expect(calibri[0]!.url).toMatch(/Carlito-Bold/)
    expect(calibri[0]!.bold).toBe(true)
    expect(calibri.at(-1)!.url).toMatch(/NotoSansSC/)
    expect(chooseFaces(style('"Times New Roman"'))[0]!.url).toMatch(/LiberationSerif-Regular/)
    expect(chooseFaces(style('Arial', '400', 'italic'))[0]!.url).toMatch(/LiberationSans-Italic/)
    expect(chooseFaces(style('Cambria'))[0]!.url).toMatch(/Caladea-Regular/)
    expect(chooseFaces(style('"Courier New"'))[0]!.url).toMatch(/LiberationMono/)
    // an unknown font: Carlito first, as Excel's default sans
    expect(chooseFaces(style('Wingdings'))[0]!.url).toMatch(/Carlito-Regular/)
    // the CJK face has no bold: it is drawn bold by outlining
    expect(chooseFaces(style('SimSun', '700')).at(-1)!.bold).toBe(false)
  })
})
