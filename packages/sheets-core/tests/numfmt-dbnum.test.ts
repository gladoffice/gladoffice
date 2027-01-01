// SPDX-License-Identifier: Apache-2.0
// Chinese numerals under [DBNum1]/[DBNum2] General formats (docs/spec/editors.md,
// Chinese numerals), as Excel 2024 shows fixtures/sheets/27.
import { describe, expect, it } from 'vitest'

import { textFunction } from '../src/display-text'
import { excelNumberText, formatCellValue } from '../src/number-format'
import { chineseNumerals } from '../src/numfmt-dbnum'

const FINANCIAL = '[DBNum2][$-804]General'
const ORDINARY = '[DBNum1][$-804]General'

describe('chineseNumerals', () => {
  it('[DBNum2] General reads a number out in financial numerals', () => {
    expect(chineseNumerals(FINANCIAL, '12345')).toBe('壹万贰仟叁佰肆拾伍')
    expect(chineseNumerals('[DBNum2]General', '15')).toBe('壹拾伍')
    expect(chineseNumerals('[DBNum2][$-804]General"元"', '300元')).toBe('叁佰元')
    // the cell display goes through the same rule
    expect(excelNumberText(FINANCIAL, 12345)).toBe('壹万贰仟叁佰肆拾伍')
  })

  it('TEXT writes an amount in words from [DBNum2] alone and from the Chinese name of General', () => {
    for (const code of ['[DBNum2]', '[dbnum2]G/通用格式', '[DBNum2][$-804]General'])
      expect(textFunction(1234, code, false), code).toBe('壹仟贰佰叁拾肆')
    expect(textFunction(-12.5, '[DBNum2]', false)).toBe('-壹拾贰.伍')
    expect(textFunction(12.5, 'G/通用格式"元"', false)).toBe('12.5元')
    expect(textFunction(12, '[DBNum1]@', false)).toBe('12')
  })

  it('[DBNum1] General reads a number out in ordinary numerals', () => {
    expect(chineseNumerals(ORDINARY, '12345')).toBe('一万二千三百四十五')
    expect(chineseNumerals(ORDINARY, '10')).toBe('一十')
  })

  it('zeros, decimals and signs read as Excel shows them', () => {
    expect(chineseNumerals(FINANCIAL, '0')).toBe('零')
    expect(chineseNumerals(ORDINARY, '0')).toBe('〇')
    expect(chineseNumerals(FINANCIAL, '1005')).toBe('壹仟零伍')
    expect(chineseNumerals(ORDINARY, '1005')).toBe('一千〇五')
    expect(chineseNumerals(FINANCIAL, '100100')).toBe('壹拾万零壹佰')
    expect(chineseNumerals(FINANCIAL, '100000000')).toBe('壹亿')
    expect(chineseNumerals(FINANCIAL, '100000001')).toBe('壹亿零壹')
    expect(chineseNumerals(FINANCIAL, '120000')).toBe('壹拾贰万')
    expect(chineseNumerals(FINANCIAL, '-12.05')).toBe('-壹拾贰.零伍')
    expect(chineseNumerals(ORDINARY, '0.5')).toBe('〇.五')
  })

  it('Traditional locales use Traditional numerals', () => {
    expect(chineseNumerals('[DBNum2][$-404]General', '12345')).toBe('壹萬貳仟參佰肆拾伍')
    expect(chineseNumerals('[DBNum1][$-C04]General', '100000000')).toBe('一億')
  })

  it('formats without General or with a non-Chinese locale are left alone', () => {
    expect(chineseNumerals('General', '12345')).toBeNull()
    expect(chineseNumerals('[DBNum2][$-804]0.00', '12345.00')).toBeNull()
    expect(chineseNumerals('[DBNum1][$-411]General', '12345')).toBeNull()
    expect(chineseNumerals('[DBNum3][$-804]General', '12345')).toBeNull()
    expect(chineseNumerals('[DBNum1][$-804]yy"年"', '26年')).toBeNull()
    expect(chineseNumerals('[DBNum1][$-411]yyyy"年"', '2026年')).toBeNull()
    expect(chineseNumerals('"[DBNum2]"General', '12345')).toBeNull()
  })

  it('the section that shows the value alone gives the numerals and the locale', () => {
    const dates = '[>=1][DBNum1][$-804]yyyy/m/d;h:mm'
    expect(formatCellValue(dates, 46387)).toBe('二〇二六/十二/三十一')
    expect(formatCellValue(dates, 0.25)).toBe('6:00')
    expect(formatCellValue('General;[DBNum2][$-804]General', 12)).toBe('12')
    expect(formatCellValue('[DBNum2][$-804]General;-General', -12)).toBe('-12')
    expect(formatCellValue('[DBNum2][$-804]General;@', -12)).toBe('-壹拾贰')
    expect(formatCellValue('[DBNum2][$-804]General;[DBNum2][$-404]-General', -20000)).toBe('-貳萬')
  })

  it('quoted and escaped digits stay as written', () => {
    expect(formatCellValue('[DBNum1][$-804]"Q4 "yyyy"年"m"月"d"日"', 46387)).toBe(
      'Q4 二〇二六年十二月三十一日',
    )
    expect(formatCellValue('[DBNum2][$-804]\\7General"m2"', 12)).toBe('7壹拾贰m2')
  })

  it('named locales: the Chinese ones have their numerals, any other keeps Arabic digits', () => {
    expect(formatCellValue('[DBNum1][$-ko-KR]yyyy/m/d', 46387)).toBe('2026/12/31')
    expect(formatCellValue('[DBNum1][$-xx]yyyy/m/d', 46387)).toBe('2026/12/31')
    expect(formatCellValue('[DBNum2][$-zh-CN]General', 20000)).toBe('贰万')
    expect(formatCellValue('[DBNum2][$-zh-TW]General', 20000)).toBe('貳萬')
  })

  it('dates and times read as the Chinese formats of Excel’s Format Cells show them', () => {
    const shown = (pattern: string, value: number) => excelNumberText(pattern, value)
    expect(shown('[DBNum1][$-804]yyyy"年"m"月"d"日";@', 46387)).toBe('二〇二六年十二月三十一日')
    expect(shown('[DBNum1][$-804]yyyy"年"m"月";@', 46388)).toBe('二〇二七年一月')
    expect(shown('[DBNum1][$-804]m"月"d"日";@', 46306)).toBe('十月十一日')
    expect(shown('[DBNum1][$-804]h"时"mm"分";@', 0.6)).toBe('十四时二十四分')
    expect(shown('[DBNum1][$-804]h"时"mm"分";@', 7 / 24 + 5 / 1440)).toBe('七时〇五分')
    expect(shown('[DBNum1][$-804]上午/下午h"时"mm"分";@', 0.6)).toBe('下午二时二十四分')
    expect(shown('[DBNum2][$-804]yyyy"年"m"月"d"日"', 46387)).toBe('贰零贰陆年壹拾贰月叁拾壹日')
  })
})
