// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats: typed values and CSV files
import { afterEach, expect, it } from 'vitest'
import { useRegionFormats } from '../src/region-formats'
import { regionCsv, regionInput } from '../src/region-input'

afterEach(() => useRegionFormats(undefined))

it('typed numbers and dates are read as the region writes them', () => {
  useRegionFormats('DE')
  expect(regionInput('1,5')).toEqual({ v: 1.5 })
  expect(regionInput('1.234,5')).toEqual({ v: 1234.5, z: '#,##0.00' })
  // a date in the region's order takes its short date, which Save writes as format 14
  expect(regionInput('9.3.2016')).toEqual({ v: 42438, z: 'd.m.yyyy' })
  expect(regionInput('09.03.2016')).toEqual({ v: 42438, z: 'd.m.yyyy' })
  expect(regionInput('14:30')).toMatchObject({ z: 'hh:mm' })
  for (const text of ['Apfel', '=1+1', '007']) expect(regionInput(text)).toBeNull()
  useRegionFormats('FR')
  expect(regionInput('1 234,5')).toMatchObject({ v: 1234.5 })
  useRegionFormats('GB')
  expect(regionInput('9/3/2016')).toEqual({ v: 42438, z: 'dd/mm/yyyy' })
})

it('en-US leaves typing to the grid', () => {
  expect(regionInput('3/9/2016')).toBeNull()
  expect(regionInput('1,5')).toBeNull()
})

it("a CSV file's numbers are read as the region writes them", () => {
  useRegionFormats('DE')
  expect(regionCsv('Ware;Preis;Code\r\nApfel;1,5;007\r\nBirne;"1.234,50";+49\r\n', ';')).toBe(
    'Ware;Preis;Code\r\nApfel;1.5;007\r\nBirne;1234.5;+49\r\n',
  )
  useRegionFormats(undefined)
  expect(regionCsv('a;1,5\r\n', ';')).toBe('a;1,5\r\n')
})
