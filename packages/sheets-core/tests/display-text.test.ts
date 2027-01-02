// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { displayText, formatKind, textFunction, valueText } from '../src/display-text'

describe('displayText', () => {
  it('formats like the grid and shifts only calendar dates in 1904 workbooks', () => {
    expect(displayText('x', undefined, false)).toBe('x')
    expect(displayText(true, undefined, false)).toBe('TRUE')
    expect(displayText(null, undefined, false)).toBe('')
    expect(displayText(1234.5, undefined, false)).toBe('1234.5')
    expect(displayText(0.256, '0.0%', false)).toBe('25.6%')
    expect(displayText(45000, 'm/d/yyyy', false)).toBe('3/15/2023')
    expect(displayText(45000, 'm/d/yyyy', true)).toBe('3/16/2027')
    expect(displayText(1.5, '[h]:mm', true)).toBe('36:00')
    expect(displayText(0.5, 'h:mm AM/PM', true)).toBe('12:00 PM')
  })

  it('shares the grid formatter: corpus cells numfmt alone shows wrong', () => {
    expect(displayText(1.8744045912597986e-8, '0.0000000000', false)).toBe('0.0000000187')
    expect(displayText(0.0595, '0.0%', false)).toBe('6.0%')
    expect(displayText(347.99232604148267, '0.000000000000000', false)).toBe('347.992326041483000')
    expect(displayText(123, '[$-3000401]0', false)).toBe('١٢٣')
    expect(displayText(45440, '[$]ggge"年"m"月"d"日";@', false)).toBe('2024年5月28日')
    // SH152-Custom-Cell-Format.xlsx: text takes the pattern's text section
    const custom = '_(* #,##0.0000_);_(* \\(#,##0.0000\\);_(* "-"??_);"This is the value: "@'
    expect(displayText('abc', custom, false)).toBe('This is the value: abc')
    expect(displayText('abc', '0.00', false)).toBe('abc')
  })
})

describe('valueText', () => {
  it('writes an elapsed time as a duration, never as a time of day or a date', () => {
    expect(valueText(1.5, '[h]:mm', false)).toBe('36:00:00')
    expect(valueText(1.5, '[h]:mm:ss', true)).toBe('36:00:00')
    expect(valueText(0.5, '[ss]', false)).toBe('12:00:00')
    expect(valueText(0.25, '[mm]:ss', false)).toBe('06:00:00')
    // a bracket inside quotes is text, not an elapsed part
    expect(valueText(0.5, 'h:mm "[h]"', false)).toBe('12:00:00')
    expect(valueText(45296, 'yyyy-mm-dd', false)).toBe('2024-01-05')
  })

  it('writes a computed number with 15 significant digits, as the grid shows it', () => {
    expect(valueText(0.1 + 0.2, undefined, false)).toBe('0.3')
    expect(valueText(1 / 3, 'General', false, ',')).toBe('0,333333333333333')
    expect(valueText(82000, '#,##0', false)).toBe('82000')
  })

  it('writes a whole number of 16 digits in full, never rounded to 15', () => {
    expect(valueText(4111111111111111, undefined, false)).toBe('4111111111111111')
    expect(valueText(-1234567890123456, '0', false, ',')).toBe('-1234567890123456')
    // the grid still shows 15 digits, as Excel does
    expect(displayText(4111111111111111, '0', false)).toBe('4111111111111110')
  })
})

describe('textFunction', () => {
  it('TEXT carries rounded seconds into the next day and its AM marker', () => {
    expect(textFunction(45000.999999, 'yyyy-mm-dd h:mm:ss AM/PM', false)).toBe(
      '2023-03-16 12:00:00 AM',
    )
    expect(textFunction(0.9999999, 'h:mm:ss.0 A/P', false)).toBe('12:00:00.0 A')
    expect(textFunction(0.999999, '[mm]:ss.0', false)).toBe('1439:59.9')
  })

  it('TEXT keeps the sign of a tiny percentage until it rounds to zero', () => {
    expect(textFunction(-1e-9, '0.00000000%', false)).toBe('-0.00000010%')
    expect(textFunction(-1e-11, '0.00000000%', false)).toBe('0.00000000%')
  })

  it('TEXT keeps fractional and scientific currency prices', () => {
    expect(textFunction(12.375, '$# ?/8', false)).toBe('$12 3/8')
    expect(textFunction(0.0012345, '$0.00E+00', false)).toBe('$1.23E-03')
  })

  it('TEXT rounds currency and signed sections without switching to the zero section', () => {
    expect(textFunction(1.005, '$#,##0.00', false)).toBe('$1.01')
    expect(textFunction(-1.005, '#,##0.00;(#,##0.00)', false)).toBe('(1.01)')
    expect(textFunction(-0.01005, '0.00%;[Red](0.00%)', false)).toBe('(1.01%)')
    expect(textFunction(0.001, '0.00;(0.00);"-"', false)).toBe('0.00')
  })

  // the CLI's engine runs the same table (packages/cli/tests/xlsx-text-function.test.ts)
  const cases = JSON.parse(
    readFileSync(join(import.meta.dirname, 'text-function-cases.json'), 'utf8'),
  ) as { code: string; value: number; expected: string }[]

  it('matches Excel on the shared case table', () => {
    expect(cases.map((c) => textFunction(c.value, c.code, false))).toEqual(
      cases.map((c) => c.expected),
    )
  })

  // the native engine's own test has the same cases (sheets_text.rs)
  it('TEXT shows a quoted h, m or s as text, never as an elapsed time', () => {
    expect(textFunction(0.5, 'hh"h"mm', false)).toBe('12h00')
    expect(textFunction(0.5, 'hh\\hmm', false)).toBe('12h00')
    expect(textFunction(0.5, 'h" h "m" m "s" s"', false)).toBe('12 h 0 m 0 s')
    expect(textFunction(1.5, '[h]"h"mm', false)).toBe('36h00')
    expect(textFunction(0.5, '"[h]"hh', false)).toBe('[h]12')
    expect(textFunction(7, '0"h"', false)).toBe('7h')
  })

  it('TEXT has no text for a code that is no format', () => {
    // test.xlsx (ed20d4741c89) A4: Excel saved #VALUE!
    expect(textFunction(1.23, '#"°F""', false)).toBeNull()
    expect(textFunction(1.23, '"######"', false)).toBe('######')
    // a cell keeps the error text of numfmt
    expect(displayText(1.23, '#"°F""', false)).toBe('######')
  })

  it('TEXT keeps the whole part in a fraction without an integer, and a tie before a percent sign', () => {
    expect(textFunction(2.01, '#_#/#', false)).toBe('2 /1')
    expect(textFunction(2.01, '?/?', false)).toBe('2/1')
    expect(textFunction(1035, '0.00%E+#', false)).toBe('1.04%E+3')
  })

  it('an elapsed unit alone or repeated takes no days of the 1904 epoch', () => {
    expect(textFunction(1.5, '[h]', true)).toBe('36')
    expect(textFunction(1.5, '[mm]', true)).toBe('2160')
    expect(textFunction(1.5, '[h] "hours ("h")"', true)).toBe('36 hours (36)')
    expect(displayText(1.5, '[h] "hours ("h")"', true)).toBe('36 hours (36)')
    expect(textFunction(1, 'yyyy [h]', true)).toMatch(/^1904 /)
  })

  it('TEXT pads the denominator before its digits and keeps the shown zero of a fraction', () => {
    expect(textFunction(2.5, '# 00/00', false)).toBe('2 01/02')
    expect(textFunction(0.75, '0 #/#', false)).toBe('0 3/4')
    expect(textFunction(0.5, '# ?/?', false)).toBe(' 1/2')
    expect(textFunction(5, '# ??/??', false)).toBe('5      ')
    // an engineering format holds a 0 in the mantissa: Excel's zero is not known, ours stays
    expect(textFunction(0, '##0.0E+0', false)).toBe('0.0E+0')
  })

  it('answers an empty code with an empty text and applies a text section to text', () => {
    expect(textFunction(12.3, '', false)).toBe('')
    expect(textFunction('abc', '"<"@">"', false)).toBe('<abc>')
  })
})

describe('formatKind', () => {
  it('names the kind of a pattern and calls an unparsable one an error', () => {
    expect(formatKind('General')).toBe('general')
    expect(formatKind('')).toBe('general')
    expect(formatKind('0.0%')).toBe('percent')
    expect(formatKind('m/d/yyyy')).toBe('date')
    expect(formatKind('h:mm')).toBe('time')
    expect(formatKind('#,##0.00')).toBe('grouped')
    expect(formatKind('0.00;;;;;')).toBe('error')
  })
})

it('keeps milliseconds without rounding noise in CSV and TSV', () => {
  for (const [seconds, suffix] of [
    [0.123456, '.123'],
    [0.12, '.12'],
    [0.0000001, ''],
  ] as const) {
    const time = (36610 + seconds) / 86400
    expect(valueText(time, 'hh:mm:ss', false)).toBe('10:10:10' + suffix)
    expect(valueText(45296 + time, 'yyyy-mm-dd hh:mm:ss', false)).toBe(
      '2024-01-05T10:10:10' + suffix,
    )
  }
})
