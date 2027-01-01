// SPDX-License-Identifier: Apache-2.0
// Chinese numerals under [DBNum1]/[DBNum2] General formats (docs/spec/editors.md,
// Chinese numerals), as Excel 2024 shows fixtures/sheets/27.
import { describe, expect, it } from 'vitest'

import { excelNumberText } from '../src/number-format'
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
