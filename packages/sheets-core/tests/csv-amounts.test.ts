// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { afterEach, expect, it } from 'vitest'
import { regionCsvReading } from '../src/csv-amounts'
import { useRegionFormats } from '../src/region-formats'

afterEach(() => useRegionFormats(undefined))

const lines = (text: string, decimal?: string) => regionCsvReading(text, decimal)?.marks.split('\n')

it('money and brackets of a CSV are looked up as typing reads them', () => {
  useRegionFormats('GB')
  expect(regionCsvReading('Fee,Net\n£5.50,"(1,234)"\n£6.00,(45.00)\n£5.50,$5\n')).toEqual({
    marks: [
      '.,',
      '£5.50\t5.5\t2',
      '(1,234)\t-1234\t3',
      '£6.00\t6\t2',
      '(45.00)\t-45\t0',
      '$5\t5\t4',
    ].join('\n'),
    formats: ['"£"#,##0.00', '#,##0_);(#,##0)', '$#,##0'],
  })
  // what the engine reads itself, and what is no amount
  const text =
    '1,234.50;9/3/2016;-5;007;£5 each;£5%;(12%);£007;(a);(5;Total (12);USD 5;5%;+44 (0) 20'
  expect(lines(text)).toEqual(['.,'])
  useRegionFormats('DE')
  // the comma may be the delimiter: `50 €` is a field the engine then never asks for
  expect(lines('Preis\n1.234,50 €;5 zł;€5.50\n')).toEqual([
    ',.',
    '1.234,50 €\t1234.5\t2',
    '50 €\t50\t3',
  ])
  useRegionFormats('IN')
  expect(lines('"₹1,23,456"')).toEqual(['.,,', '₹1,23,456\t123456\t2', '₹1\t1\t2'])
})

it('times of a CSV are looked up below 24 hours too', () => {
  useRegionFormats('GB')
  expect(regionCsvReading('25:30;08:30;9:05:06;24:60;3:2;12345:00;1:2:3;10:20:30:40')).toEqual({
    marks: `.,\n25:30\t1.0625\t2\n08:30\t${8.5 / 24}\t3\n9:05:06\t${32706 / 86400}\t4`,
    formats: ['[h]:mm', 'h:mm', 'h:mm:ss'],
  })
})

it('an amount keeps every decimal of its field in its format, or stays text', () => {
  useRegionFormats('GB')
  expect(regionCsvReading('£1.859;(1,234.5678);£5.5;(1.23456e5)')).toEqual({
    marks: '.,\n£1.859\t1.859\t2\n(1,234.5678)\t-1234.5678\t3\n£5.5\t5.5\t4',
    formats: ['"£"#,##0.000', '#,##0.0000_);(#,##0.0000)', '"£"#,##0.00'],
  })
  useRegionFormats('DE')
  expect(regionCsvReading('"1,859 €"')?.formats[0]).toBe('#,##0.000 "€"')
})

it('en-US looks nothing up, unless its decimal is chosen by hand', () => {
  expect(regionCsvReading('$5.50,"(1,234)"')).toBeUndefined()
  expect(lines('$5,50;1', ',')).toEqual([',.', '$5,50\t5.5\t2', '$5\t5\t3'])
})
