// SPDX-License-Identifier: Apache-2.0
// Chinese numerals under [DBNum1]/[DBNum2] General formats (docs/spec/editors.md,
// Chinese numerals), as Excel 2024 shows fixtures/sheets/27.
import { describe, expect, it } from 'vitest'

import { chineseNumerals } from '../src/renderer/numfmt-dbnum'
import { fixFormattedValue } from '../src/renderer/numfmt-fix'

const FINANCIAL = '[DBNum2][$-804]General'
const ORDINARY = '[DBNum1][$-804]General'

describe('chineseNumerals', () => {
  it('[DBNum2] General reads a number out in financial numerals', () => {
    expect(chineseNumerals(FINANCIAL, '12345')).toBe('壹万贰仟叁佰肆拾伍')
    expect(chineseNumerals('[DBNum2]General', '15')).toBe('壹拾伍')
    expect(chineseNumerals('[DBNum2][$-804]General"元"', '300元')).toBe('叁佰元')
    // the cell display goes through the same rule
    expect(fixFormattedValue(FINANCIAL, 12345, '12345')).toBe('壹万贰仟叁佰肆拾伍')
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
    expect(chineseNumerals('[DBNum2][$-804]yyyy"年"', '2026年')).toBeNull()
    expect(chineseNumerals('"[DBNum2]"General', '12345')).toBeNull()
  })
})
