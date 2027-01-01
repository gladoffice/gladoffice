// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { expect, it } from 'vitest'
import { halfWidthFormula } from '../src/typed-formula'

it('a formula typed with full-width signs, digits and letters is read as its half-width form', () => {
  const read = {
    '＝ＳＵＭ（Ａ１，Ａ２）': '=SUM(A1,A2)',
    '=sum（a1：a3）＊１．５％': '=SUM(A1:A3)*1.5%',
    '＝$Ａ$１　＋　Sheet2！b2': '=$A$1 + Sheet2!B2',
    '＝｛１，２；３，４｝': '={1,2;3,4}',
    '＝Ａ１＜＞Ｂ１': '=A1<>B1',
    // the full-width quote is a quote, what it holds stays
    '＝ＩＦ（Ａ１＝＂（はい）＂，"１，２"，""）': '=IF(A1="（はい）","１，２","")',
    "＝'２月（案）'！Ａ１": "='２月（案）'!A1",
    '＝ＳＵＭ（売上２０２６，売上表［単価（円）］，[＠数量]）':
      '=SUM(売上２０２６,売上表[単価（円）],[＠数量])',
    '="a""（"＆Ａ１': '="a""（"&A1',
  }
  for (const [typed, formula] of Object.entries(read))
    expect(halfWidthFormula(typed), typed).toBe(formula)
})

it('a text and a formula in half-width signs stay as they are', () => {
  for (const text of ['（注）', '＝', '=SUM(A1,A2)', '="（１）"', "='２月'!A1", '１＝１', ''])
    expect(halfWidthFormula(text), text).toBeNull()
})
