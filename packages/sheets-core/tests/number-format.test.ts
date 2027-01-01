// SPDX-License-Identifier: Apache-2.0
// Values and formats are real corpus cells (tools/sheets-fidelity, s500 run); the
// expected text is Excel's (LibreOffice's CSV export where the two agree).
import { describe, expect, it } from 'vitest'

import {
  decimalRoundForPattern,
  excelNumberText,
  fixedDecimalText,
  formatCellValue,
  hostLocalePattern,
  isCalendarDatePattern,
} from '../src/number-format'

it('reads a comma before the decimal point as thousands', () => {
  expect(formatCellValue('#,.#,', 1234567)).toBe('1.2')
  expect(formatCellValue('#,##0,.0;(#,##0,.0)', -1234567)).toBe('(1,234.6)')
  expect(formatCellValue('0,.00"k0,.0"', 1500)).toBe('1.50k0,.0')
  expect(formatCellValue('#,##0.0', 1234.5)).toBe('1,234.5')
})

describe('fixedDecimalText', () => {
  it('rebuilds tiny values numfmt prints in exponent form', () => {
    // functions-excel-2010.xlsx: numfmt prints 0.87e-800000
    expect(formatCellValue('0.0000000000', 1.8744045912597986e-8)).toBe('0.0000000187')
    expect(fixedDecimalText('0.0000000000', 1e-7)).toBe('0.0000001000')
    expect(fixedDecimalText('0.0000000000', -9.99e-7)).toBe('-0.0000009990')
  })

  it('keeps 15 significant digits and pads the rest with zeros', () => {
    // FormulaEvalTestData_Copy.xlsx: numfmt prints 347.992326041482670 and 10953.74169657668
    expect(formatCellValue('0.000000000000000', 347.99232604148267)).toBe('347.992326041483000')
    expect(formatCellValue('0.00000000000', 10953.741696576677)).toBe('10953.74169657670')
    expect(formatCellValue('0', 12345678901234568)).toBe('12345678901234600')
  })

  it('rounds the decimal digits half away from zero', () => {
    // AverageTaxRates.xlsx: numfmt prints 5.9%
    expect(formatCellValue('0.0%', 0.0595)).toBe('6.0%')
    expect(formatCellValue('0.00', 1.005)).toBe('1.01')
    expect(formatCellValue('0', -2.5)).toBe('-3')
    expect(formatCellValue('0.0', 9.96)).toBe('10.0')
  })

  it('handles grouping, minimum integer digits, percent and huge values', () => {
    expect(fixedDecimalText('#,##0.00', 1.23e21)).toBe('1,230,000,000,000,000,000,000.00')
    expect(fixedDecimalText('0.00000000%', 1.87e-8)).toBe('0.00000187%')
    expect(formatCellValue('#,##0', 1234567.5)).toBe('1,234,568')
    expect(formatCellValue('000.0', 1.25)).toBe('001.3')
    expect(formatCellValue('#.00', 0.5)).toBe('.50')
    expect(formatCellValue('0.00', 0)).toBe('0.00')
  })

  it('drops trailing zeros down to the required decimals under # placeholders', () => {
    // 2026_08_02_projets_ri.xlsx: numfmt prints 3174499.9999999995
    expect(formatCellValue('#0.#################', 3174499.9999999995)).toBe('3174500.')
    expect(formatCellValue('#0.#################', 0.1 + 0.2)).toBe('0.3')
    expect(formatCellValue('0.0#', 1.25)).toBe('1.25')
    expect(formatCellValue('0.0#', 1.2)).toBe('1.2')
    expect(formatCellValue('0.0#', 1.996)).toBe('2.0')
    expect(formatCellValue('0.##', 5)).toBe('5.')
  })

  it('leaves other patterns to numfmt', () => {
    expect(fixedDecimalText('0.00E+00', 1.87e-8)).toBeNull()
    expect(fixedDecimalText('"$"0.0000000000', 1.87e-8)).toBeNull()
    expect(fixedDecimalText('0.#0', 1.87e-8)).toBeNull()
    expect(fixedDecimalText('0,.00', 1.23e21)).toBeNull()
    expect(fixedDecimalText('#,##0,.00', 1.23e21)).toBeNull()
    expect(fixedDecimalText('0,000.00', 1.23e21)).toBeNull()
    expect(fixedDecimalText('General', 1)).toBeNull()
  })
})

describe('excelNumberText', () => {
  it('returns null where numfmt already shows what Excel shows', () => {
    expect(excelNumberText('0.00', 1.23)).toBeNull()
    expect(excelNumberText('m/d/yyyy', 45000)).toBeNull()
  })

  it('shows numeral shapes of an extended LCID', () => {
    // right-to-left.xlsx: 123 under [$-3000401]0 is Eastern Arabic digits
    expect(formatCellValue('[$-3000401]0', 123)).toBe('١٢٣')
    expect(formatCellValue('[$-2000000]0.0', 12.5)).toBe('١٢.٥')
    expect(formatCellValue('[$-3000429]0', 456)).toBe('۴۵۶')
    expect(formatCellValue('[$-D00041E]0', 7)).toBe('๗')
    expect(formatCellValue('[$-409]0', 7)).toBe('7')
  })

  it('spells out Japanese eras under a ja locale tag', () => {
    expect(formatCellValue('[$-411]ggge"年"m"月"d"日";@', 45440)).toBe('令和6年5月28日')
    expect(formatCellValue('[$-411]ge.m.d', 45440)).toBe('R6.5.28')
    expect(formatCellValue('[$-411]gge"年"', 34000)).toBe('平5年')
    expect(formatCellValue('[$-411]ggg ee', 3000)).toBe('明治 41')
    expect(formatCellValue('[$-411]ggge', 43586)).toBe('令和1')
    expect(formatCellValue('[$-411]ggge', 43585)).toBe('平成31')
  })

  it('prints nothing for an empty [$] token (tdf161301.xlsx: ###### before)', () => {
    expect(formatCellValue('[$]ggge"年"m"月"d"日";@', 45440)).toBe('2024年5月28日')
  })

  it('shows the system long date for [$-F800] (Issue364.xlsx)', () => {
    expect(formatCellValue('[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy', 43191)).toBe(
      'Sunday, April 1, 2018',
    )
    expect(formatCellValue('[$-F400]h:mm:ss\\ AM/PM', 0.625)).toBe('3:00:00 PM')
  })

  it('shows the one-letter a/p marker on a 12-hour clock (DateFormatTests.xlsx)', () => {
    // Tests!A11, A17, A30: =TEXT(C, "hh:mm:ss a/p") and similar
    expect(formatCellValue('hh:mm:ss a/p', 17816.607951388887)).toBe('02:35:27 p')
    expect(formatCellValue('H:M:S.00 a/p', 17816.607951388887)).toBe('2:35:27.00 p')
    expect(formatCellValue('hh:mm:ss A/P', 36191.170208437499)).toBe('04:05:06 A')
    expect(formatCellValue('h "a/p" a/p', 0.75)).toBe('6 a/p p')
    // the grid too: Univer's own text has no such marker
    expect(excelNumberText('h a/p', 0.75)).toBe('6 p')
  })

  it('shows the Chinese marker for morning and afternoon on a 12-hour clock', () => {
    expect(formatCellValue('上午/下午h"时"mm"分";@', 0.6)).toBe('下午2时24分')
    expect(formatCellValue('上午/下午hh"時"mm"分"', 0.25)).toBe('上午06時00分')
    expect(excelNumberText('上午/下午h"时"mm"分"', 0.6)).toBe('下午2时24分')
    // the format's own locale names the halves of the day
    expect(formatCellValue('[$-804]上午/下午h:mm', 0.25)).toBe('上午6:00')
    expect(formatCellValue('[$-ko-KR]h a/p', 0.25)).toBe('6 a')
    expect(formatCellValue('[>=1]h A/P;[$-411]h 上午/下午', 0.25)).toBe('6 上午')
  })

  it('reads a lowercase e+ or e- as an exponent in a number pattern (NumberFormatTests.xlsx)', () => {
    expect(formatCellValue('#,##0.00e+00', 3.14159)).toBe('3.14e+00')
    expect(formatCellValue('|0.0|e-|0|', 123456.789)).toBe('|1.2|e|5|')
    expect(formatCellValue('0.00E+00', 31234.5)).toBe('3.12E+04')
    expect(formatCellValue('e-m-d', 45440)).toBe('2024-5-28')
    // the grid shows excelNumberText's correction over Univer's own text
    expect(excelNumberText('0.00e+00', 1234)).toBe('1.23e+03')
  })

  it('rounds the mantissa of a scientific format on its decimal digits', () => {
    // numfmt rounds 103.49999999999999 for 1035
    expect(formatCellValue('0.00E+00', 1035)).toBe('1.04E+03')
    expect(formatCellValue('0.00E+00', -1035)).toBe('-1.04E+03')
    expect(formatCellValue('0.00e+00', 1035)).toBe('1.04e+03')
    expect(formatCellValue('0.00E+00', 1.035e-7)).toBe('1.04E-07')
    expect(formatCellValue('0.00E+00', 9995)).toBe('1.00E+04')
    expect(formatCellValue('0E+00', 0)).toBe('0E+00')
    // every half of three digits goes up
    for (let n = 1005; n < 10_000; n += 10)
      expect(formatCellValue('0.00E+00', n), String(n)).toBe(
        `${((n + 5) / (n >= 9995 ? 10_000 : 1000)).toFixed(2)}E+0${n >= 9995 ? 4 : 3}`,
      )
    // the exponent a multiple of three
    expect(formatCellValue('##0.0E+0', 12345)).toBe('12.3E+3')
    expect(formatCellValue('##0.0E+0', 1.035e-5)).toBe('10.4E-6')
    expect(formatCellValue('##0.0E+0', 999950)).toBe('1.0E+6')
    // the section of the value's sign
    expect(formatCellValue('0.00E+00;[Red]-0.0E+00', 1035)).toBe('1.04E+03')
    expect(formatCellValue('0.00E+00;[Red]-0.0E+00', -1250)).toBe('-1.3E+03')
    expect(formatCellValue('0.00E+00_);(0.00E+00)', -1035)).toBe('(1.04E+03)')
    // the section its condition chooses, and never another one after the rounding
    expect(formatCellValue('[>=1000]0.00E+00;0.0', 1035)).toBe('1.04E+03')
    expect(formatCellValue('[>=1000]0.00E+00;0.0', 12.34)).toBe('12.3')
    expect(formatCellValue('[<1]0.0;[<2000]0.00E+00;0', 1035)).toBe('1.04E+03')
    expect(formatCellValue('[<1000]0E+00;"big"', 999.5)).not.toBe('big')
    // rounded up, the largest number is no number
    expect(formatCellValue('0.00E+00', 1.797e308)).toBe('1.80E+308')
  })

  it('scales by every percent sign, and by thousands beside them', () => {
    expect(formatCellValue('0%%', 0.5)).toBe('5000%%')
    expect(formatCellValue('0,.0%', 1234)).toBe('123.4%')
    expect(formatCellValue('0.0%', 0.125)).toBe('12.5%')
  })

  it('carries a fraction that rounds to one into the integer before it', () => {
    expect(formatCellValue('# ?/?', 0.96).trim()).toBe('1')
    expect(formatCellValue('# ??/??', 2.96)).toBe('2 24/25')
    expect(formatCellValue('# ??/100', 0.98).trim()).toBe('98/100')
    expect(formatCellValue('# ?/?', 1.5)).toBe('1 1/2')
  })

  it('applies the 1904 shift before the corrections', () => {
    expect(formatCellValue('[$-411]ggge', 45440 - 1462, { date1904: true })).toBe('令和6')
  })
})

describe('shared pattern helpers', () => {
  it('rounds half-way values within the original section', () => {
    expect(decimalRoundForPattern('0.00', -1.005)).toBe(-1.01)
    expect(decimalRoundForPattern('[<1]0.00;0.0', 0.995)).toBeNull()
  })

  it('keeps the host separators for [$sym-LCID] tags', () => {
    expect(hostLocalePattern('[$$-2C0A]\\ #,##0.00')).toBe('[$$]\\ #,##0.00')
    expect(hostLocalePattern('[$]#,##0.00')).toBe('#,##0.00')
  })

  it('tells calendar dates from times', () => {
    expect(isCalendarDatePattern('[$]dd/mm/yyyy')).toBe(true)
    expect(isCalendarDatePattern('[h]:mm')).toBe(false)
    // ElapsedFormatTests.xlsx: numfmt types elapsed seconds as a date
    expect(isCalendarDatePattern('[s]')).toBe(false)
    expect(isCalendarDatePattern('[ss].000')).toBe(false)
    expect(formatCellValue('[s].000', 1.5, { date1904: true })).toBe('129600.000')
  })
})
