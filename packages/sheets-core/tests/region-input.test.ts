// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { afterEach, expect, it } from 'vitest'
import { displayText } from '../src/display-text'
import { regionFormats, useRegionFormats } from '../src/region-formats'
import { regionValue } from '../src/region-input'

afterEach(() => useRegionFormats(undefined))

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

it('en-US reads nothing', () => {
  for (const text of ['1.5', '3/9/2016', '1,5']) expect(regionValue(text, true)).toBeNull()
})
