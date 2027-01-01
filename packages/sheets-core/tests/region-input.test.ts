// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { afterEach, expect, it } from 'vitest'
import { regionLocale } from '@gladoffice/platform/region'
import { readNumber, regionMarks } from '@gladoffice/platform/region-number'
import { regionCsvReading } from '../src/csv-amounts'
import { displayText } from '../src/display-text'
import { regionFormats, useRegionFormats } from '../src/region-formats'
import { regionValue } from '../src/region-input'

afterEach(() => useRegionFormats(undefined))

it('a sheet and a chart table read a number by the same rules', () => {
  for (const code of ['DE', 'CH', 'IN', 'FR']) {
    useRegionFormats(code)
    const marks = regionMarks(regionLocale(code))
    expect([marks.decimal, marks.group]).toEqual([regionFormats().decimal, regionFormats().group])
    const text = new Intl.NumberFormat(marks.locale, { numberingSystem: 'latn' }).format(1234567.5)
    expect(readNumber(text, true, marks)).toEqual(regionValue(text, true))
  }
})

it('the region reads numbers and dates as it writes them', () => {
  useRegionFormats('DE')
  expect(regionValue('1,5')).toEqual({ v: 1.5 })
  expect(regionValue('-1,56')).toEqual({ v: -1.56 })
  expect(regionValue(',5')).toEqual({ v: 0.5 })
  expect(regionValue('1.234,5')).toEqual({ v: 1234.5, z: '#,##0.00' })
  expect(regionValue('1.234')).toEqual({ v: 1234, z: '#,##0' })
  expect(regionValue('1,25E-3')).toEqual({ v: 0.00125, z: '0.00E+00' })
  expect(regionValue('9.3.2016')).toEqual({ v: 42438, z: 'd.m.yyyy' })
  expect(regionValue('09.03.16')).toEqual({ v: 42438, z: 'd.m.yyyy' })
  expect(regionValue('2016-03-09')).toEqual({ v: 42438, z: 'd.m.yyyy' })
  // Excel's serials count 29 February 1900
  expect(regionValue('1.1.1900')).toEqual({ v: 1, z: 'd.m.yyyy' })
  const notRead = [
    '192.168.1.1',
    '1.5',
    '1.23',
    '123456789012345678',
    '007',
    '+49',
    'Apfel',
    '31.2.2016',
    '9.3.1899',
    '1,5%',
    '1,5e309',
    '9.3',
    '',
    '-',
  ]
  for (const text of notRead) expect(regionValue(text), text).toBeNull()
  // long numbers with a decimal part are numbers still, as in Excel
  expect(regionValue('1234567890123456,5')?.v).toBeCloseTo(1234567890123456.5, -1)

  // typing also reads a percent and a date without its year
  expect(regionValue('1,5%', true)).toEqual({ v: 0.015, z: '0.00%' })
  expect(regionValue('9.3.', true)).toMatchObject({ z: 'd-mmm' })

  useRegionFormats('FR')
  expect(regionValue('1 234,5')).toMatchObject({ v: 1234.5 })
  expect(regionValue('1 234,5')).toMatchObject({ v: 1234.5 })
  useRegionFormats('CH')
  expect(regionValue("1'234.5")).toMatchObject({ v: 1234.5 })
  expect(regionValue('1’234.5')).toMatchObject({ v: 1234.5 })
  useRegionFormats('GB')
  expect(regionValue('9/3/2016')).toEqual({ v: 42438, z: 'dd/mm/yyyy' })
  const thisYear = regionValue('9/3', true)
  expect(thisYear && displayText(thisYear.v, 'yyyy-mm-dd', false)).toBe(
    `${new Date().getFullYear()}-03-09`,
  )
  useRegionFormats('NZ')
  expect(regionValue('3/4/2026')?.v).toBe(regionValue('2026-04-03')?.v)
  useRegionFormats('JP')
  expect(regionValue('2016/3/9')).toMatchObject({ v: 42438 })
  expect(regionValue('16/3/9')).toBeNull()
  useRegionFormats('KG')
  // its short date is `yyyy-dd-mm`
  expect(regionValue(displayText(42438, regionFormats().shortDate, false))).toMatchObject({
    v: 42438,
  })
})

it('Mexico reads a decimal point', () => {
  useRegionFormats('MX')
  expect(regionFormats()).toMatchObject({ locale: 'es-MX', decimal: '.', group: ',' })
  expect(regionValue('1.5')).toEqual({ v: 1.5 })
  expect(regionValue('1,234.50')).toEqual({ v: 1234.5, z: '#,##0.00' })
  expect(regionValue('1,5')).toBeNull()
  expect(displayText(1234.5, '#,##0.00', false)).toBe('1,234.50')
  expect(regionValue('9/3/2016')).toMatchObject({ v: 42438 })
})

it('India groups by two before the last three digits', () => {
  for (const region of ['IN', 'BD']) {
    useRegionFormats(region)
    expect(regionValue('1,23,456', true)).toEqual({ v: 123456, z: '#,##0' })
    expect(regionValue('-12,34,56,789.5', true)).toEqual({ v: -123456789.5, z: '#,##0.00' })
    expect(regionValue('₹1,23,456', true)?.v ?? null).toBe(123456)
    expect(regionValue('123,456', true)).toMatchObject({ v: 123456 })
    for (const text of ['1,23', '123,45,678', '1,234,56,789', '1,23,45', '0,12,345'])
      expect(regionValue(text, true), text).toBeNull()
    expect(regionValue('1,23,456')).toEqual({ v: 123456, z: '#,##0' })
  }
  useRegionFormats('GB')
  expect(regionValue('1,23,456', true)).toBeNull()
})

it('a typed date may end in a time', () => {
  useRegionFormats('DE')
  const timed = regionValue('9.3.2016 14:30', true)
  expect(timed?.z).toBe('d.m.yyyy hh:mm')
  expect(timed?.v).toBeCloseTo(42438 + 14.5 / 24, 9)
  expect(regionValue('9.3.2016 14:30:36', true)?.v).toBeCloseTo(42438.6045833, 6)
  for (const text of ['9.3.2016 24:00', '9.3.2016 9:60', '1.234 14:30', '9.3. 14:30'])
    expect(regionValue(text, true), text).toBeNull()
  // a CSV field is read as the engine reads it: a date alone
  expect(regionValue('9.3.2016 14:30')).toBeNull()
})

it('a typed date in Chinese, Japanese or Korean is a date in its region', () => {
  useRegionFormats('CN')
  expect(regionValue('2016年3月9日', true)).toEqual({ v: 42438, z: 'yyyy"年"m"月"d"日"' })
  expect(regionValue('2016年3月', true)).toEqual({ v: 42430, z: 'yyyy"年"m"月"' })
  const thisYear = regionValue('3月9日', true)!
  expect(thisYear.z).toBe('m"月"d"日"')
  expect(regionValue('3/9', true)).toEqual(thisYear)
  expect(displayText(thisYear.v, 'yyyy-mm-dd', false)).toBe(`${new Date().getFullYear()}-03-09`)
  for (const text of [
    '2016年13月1日',
    '2016年2月30日',
    '16年3月9日',
    '2016年',
    '3月',
    '2016년 3월 9일',
  ])
    expect(regionValue(text, true), text).toBeNull()
  // a CSV field is read as the engine reads it
  expect(regionValue('2016年3月9日')).toBeNull()
  useRegionFormats('JP')
  expect(regionValue('２０１６年３月９日', true)?.v).toBe(42438)
  useRegionFormats('KR')
  expect(regionValue('2016년 3월 9일', true)).toEqual({ v: 42438, z: 'yyyy"년" m"월" d"일"' })
  useRegionFormats('GB')
  expect(regionValue('2016年3月9日', true)).toBeNull()
})

it('typed full-width digits and marks are read as their half-width forms, in every region', () => {
  for (const region of ['JP', undefined]) {
    useRegionFormats(region)
    expect(regionValue('２０２６', true)).toEqual({ v: 2026 })
    expect(regionValue('－１，２３４．５', true)).toEqual({ v: -1234.5, z: '#,##0.00' })
    expect(regionValue('５０％', true)).toEqual({ v: 0.5, z: '0%' })
    expect(regionValue('（５）', true)?.v).toBe(-5)
    for (const text of ['第１', 'ＡＢＣ', '００７'])
      expect(regionValue(text, true), text).toBeNull()
  }
})

it('a typed amount of money is a number', () => {
  useRegionFormats('GB')
  expect(regionValue('£5.50', true)).toEqual({ v: 5.5, z: '"£"#,##0.00' })
  expect(regionValue('-£1,234.50', true)).toMatchObject({ v: -1234.5 })
  expect(regionValue('£-5', true)).toEqual({ v: -5, z: '"£"#,##0' })
  // a CSV field is read as the engine reads it: no money
  expect(regionValue('£5.50')).toBeNull()
  useRegionFormats('DE')
  expect(regionValue('5,50 €', true)).toEqual({ v: 5.5, z: '#,##0.00 "€"' })
  // web pages write a no-break space
  expect(regionValue('1.234,50\u00a0€', true)).toEqual({ v: 1234.5, z: '#,##0.00 "€"' })
  expect(regionValue('1.234 €', true)).toEqual({ v: 1234, z: '#,##0 "€"' })
  expect(regionValue('US$ 5', true)).toEqual({ v: 5, z: '"US$" #,##0' })
  // only the region's own letters are money
  expect(regionValue('5,50 zł', true)).toBeNull()
  useRegionFormats('PL')
  expect(regionValue('5,50 zł', true)).toEqual({ v: 5.5, z: '#,##0.00 "zł"' })
  useRegionFormats('CH')
  expect(regionValue('CHF 5.50', true)).toEqual({ v: 5.5, z: '"CHF" #,##0.00' })

  useRegionFormats(undefined)
  expect(regionValue('-$1,234.50', true)).toEqual({ v: -1234.5, z: '$#,##0.00' })
  for (const text of [
    '$',
    '€5€',
    '$1,23',
    '$5%',
    '$1e5',
    '--$5',
    '-$-5',
    '5,50 €',
    '$007',
    '$5 each',
  ])
    expect(regionValue(text, true), text).toBeNull()
})

it('a typed number in brackets is negative', () => {
  expect(regionValue('(1,234)', true)).toEqual({ v: -1234, z: '#,##0_);(#,##0)' })
  expect(regionValue('(45.00)', true)).toEqual({ v: -45 })
  expect(regionValue('($1,234.50)', true)).toEqual({ v: -1234.5, z: '$#,##0.00_);($#,##0.00)' })
  expect(displayText(-1234.5, '$#,##0.00_);($#,##0.00)', false)).toBe('($1,234.50)')
  for (const text of ['(030)', '(-5)', '(a)', '()', '(5', '-(5)', '(1) 2'])
    expect(regionValue(text, true), text).toBeNull()
  useRegionFormats('DE')
  expect(regionValue('(1.234,5)', true)).toMatchObject({ v: -1234.5 })
})

it('a typed time of 24 hours and more is a duration', () => {
  expect(regionValue('25:30', true)).toEqual({ v: 1.0625, z: '[h]:mm' })
  expect(regionValue('100:00:36', true)?.v).toBeCloseTo(100 / 24 + 36 / 86_400, 12)
  expect(displayText(1.0625, '[h]:mm', false)).toBe('25:30')
  // the grid reads a time of day; ratios and addresses are none
  for (const text of ['23:59', '25:60', '25:3', '12345:00'])
    expect(regionValue(text, true)).toBeNull()
  useRegionFormats('DE')
  expect(regionValue('25:30', true)).toEqual({ v: 1.0625, z: '[h]:mm' })
})

it('typing reads a plus, a spaced percent and a month with its year', () => {
  useRegionFormats('GB')
  expect(regionValue('+1.25%', true)).toEqual({ v: 0.0125, z: '0.00%' })
  expect(regionValue('1/2024', true)).toEqual({ v: 45292, z: 'm/yyyy' })
  expect(regionValue('13/2024', true)).toBeNull()
  useRegionFormats('FR')
  for (const text of ['12,5 %', '12,5\u00a0%', '12,5\u202f%'])
    expect(regionValue(text, true), text).toEqual({ v: 0.125, z: '0.00%' })
  // a telephone number is none; a CSV field is read as the engine reads it
  expect(regionValue('+33 123 456', true)).toBeNull()
  for (const text of ['+5', '1/2024', '12,5 %', '12 ']) expect(regionValue(text), text).toBeNull()
})

it("an accounting format's negatives are read as its positives are", () => {
  useRegionFormats('DE')
  expect(regionValue('-    1.234,50 €', true)).toEqual({ v: -1234.5, z: '#,##0.00 "€"' })
  expect(regionValue('-    1.234,50', true)).toEqual({ v: -1234.5, z: '#,##0.00' })
  useRegionFormats(undefined)
  expect(regionValue('$ (1,234.50)', true)?.v).toBe(-1234.5)
  expect(regionValue('$    1,234.50', true)?.v).toBe(1234.5)
  expect(regionValue('-    1,234.50', true)?.v).toBe(-1234.5)
  for (const text of ['Total (12)', '-$ (5)', '- a']) expect(regionValue(text, true)).toBeNull()
})

it('en-US reads no typed plain number and no date', () => {
  for (const text of ['1.5', '3/9/2016', '1,5']) expect(regionValue(text, true)).toBeNull()
  // a CSV field's number has no other reader
  expect(regionValue('1,234.5')).toEqual({ v: 1234.5, z: '#,##0.00' })
  for (const text of ['3/9/2016', '1,5']) expect(regionValue(text)).toBeNull()
})

it('only the short date’s word may follow the year', () => {
  useRegionFormats('BG')
  for (const space of ['', ' ', '\u00a0', '\u202f']) {
    const text = `9.3.2016${space}г.`
    for (const typed of [false, true])
      expect(regionValue(text, typed)).toEqual({ v: 42438, z: 'd.mm.yyyy.' })
  }
  expect(regionCsvReading('9.3.2016 г.')).toMatchObject({
    shortDate: 'd.mm.yyyy.',
    marks: ',\u00a0\tг.',
  })
  for (const text of ['9.3.2016 x.', '9.3.2016 г', '9.3 г.', '2016-03-09 г.'])
    expect(regionValue(text, true)).toBeNull()
  useRegionFormats('DE')
  expect(regionValue('9.3.2016 г.')).toBeNull()
})

it('a typed date accepts English and regional AM and PM', () => {
  useRegionFormats('DE')
  for (const space of [' ', '\u00a0', '\u202f']) {
    const text = `9.3.2016 2:30${space}PM`
    expect(regionValue(text, true)).toEqual({ v: 42438 + 14.5 / 24, z: 'd.m.yyyy hh:mm' })
    expect(regionValue(text)).toBeNull()
  }
  expect(regionValue('9/3/2016 2:30:15 pm', true)).toEqual(regionValue('9/3/2016 14:30:15', true))
  expect(regionValue('9.3.2016 12:00 AM', true)?.v).toBe(42438)
  expect(regionValue('9.3.2016 12:00 PM', true)?.v).toBe(42438.5)
  for (const time of ['0:30 AM', '13:30 pm', '2:30 XM', '2:30PM', '2:30 午後'])
    expect(regionValue(`9.3.2016 ${time}`, true)).toBeNull()
  useRegionFormats('JP')
  expect(regionValue('2016/3/9 2:30 午後', true)?.v).toBe(42438 + 14.5 / 24)
  expect(regionValue('2016/3/9 2:30 午前', true)?.v).toBe(42438 + 2.5 / 24)
})
