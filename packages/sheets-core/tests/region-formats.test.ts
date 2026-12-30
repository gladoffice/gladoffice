// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats (owner decision, 2026-12-07)
import { afterEach, expect, it } from 'vitest'
import { compareText } from '@gladoffice/xlsx-gateway/glad/text-order'
import { displayText } from '../src/display-text'
import { regionCsvReading } from '../src/csv-amounts'
import { regionFormats, useRegionFormats } from '../src/region-formats'

afterEach(() => useRegionFormats(undefined))
const show = (value: number, format: string) => displayText(value, format, false)

// 2016-03-09 14:24:00
const SERIAL = 42438.6

it('a region brings its long date, time and separators', () => {
  useRegionFormats('DE')
  expect(regionFormats()).toEqual({
    locale: 'de-DE',
    shortDate: 'd.m.yyyy',
    longDate: 'dddd, d. mmmm yyyy',
    time: 'hh:mm:ss',
    decimal: ',',
    group: '.',
  })
  expect(show(SERIAL, '[$-F800]dddd, mmmm dd, yyyy')).toBe('Mittwoch, 9. März 2016')
  expect(show(SERIAL, '[$-F400]h:mm:ss AM/PM')).toBe('14:24:00')
  expect(show(1234567.891, '#,##0.00')).toBe('1.234.567,89')
  expect(show(0.5, '0.0%')).toBe('50,0%')
  expect(show(SERIAL, 'mmmm')).toBe('März')

  useRegionFormats('JP')
  expect(regionFormats().longDate).toBe('yyyy"年"m"月"d"日"dddd')
  expect(show(SERIAL, '[$-F800]')).toBe('2016年3月9日水曜日')

  useRegionFormats('DE')
  expect(show(1500, '0.00e+00')).toBe('1,50e+03')

  useRegionFormats('CH')
  expect(regionFormats().locale).toBe('de-CH')
  expect(show(1234.5, '#,##0.00')).toBe("1'234.50")
})

it("US reads a CSV's dates only where the caller named it", () => {
  const csv = () => regionCsvReading('$5.50')
  useRegionFormats('US')
  const { marks } = csv()
  expect(csv().shortDate).toBeUndefined()
  useRegionFormats('US', true)
  expect(csv()).toMatchObject({ marks, shortDate: 'm/d/yyyy' })
  useRegionFormats(undefined, true)
  expect(csv().shortDate).toBeUndefined()
})

it("the group separator is Intl's where only it differs from numfmt's", () => {
  // owner decision, 2026-12-09: Austria groups with a space, not numfmt's `.`; Switzerland and
  // Liechtenstein with the apostrophe Intl writes
  const intl = (locale: string) =>
    new Intl.NumberFormat(locale).formatToParts(1234567.5).find((p) => p.type === 'group')!.value
  for (const [region, locale] of [
    ['AT', 'de-AT'],
    ['CH', 'de-CH'],
    ['LI', 'de-LI'],
  ] as const) {
    useRegionFormats(region)
    expect(regionFormats().locale).toBe(locale)
    expect(regionFormats().group, region).toBe(intl(locale))
    expect(show(1234.5, '#,##0.00'), region).toBe(`1${intl(locale)}234${regionFormats().decimal}50`)
  }
  useRegionFormats('AT')
  expect(regionFormats().decimal).toBe(',')
  expect(regionFormats().group).not.toBe('.')
})

it('en-US stays the default', () => {
  expect(regionFormats()).toEqual({
    locale: 'en-US',
    shortDate: 'm/d/yyyy',
    longDate: 'dddd, mmmm d, yyyy',
    time: 'h:mm:ss AM/PM',
    decimal: '.',
    group: ',',
  })
  expect(show(SERIAL, '[$-F800]dddd, mmmm dd, yyyy')).toBe('Wednesday, March 9, 2016')
  expect(show(1234567.891, '#,##0.00')).toBe('1,234,567.89')
  useRegionFormats('US')
  expect(regionFormats().locale).toBe('en-US')
})

it('a region numfmt does not know takes its names from Intl', () => {
  useRegionFormats('EE')
  expect(show(SERIAL, 'dddd, d. mmmm yyyy')).toBe('kolmapäev, 9. märts 2016')
  expect(show(1234567.5, '#,##0.0').replace(/\s/g, ' ')).toBe('1 234 567,5')
  useRegionFormats('MY')
  expect(show(SERIAL, 'mmmm')).toBe('Mac')
  useRegionFormats('TH')
  expect(show(SERIAL, '[$-F800]')).toBe('วันพุธที่ 9 มีนาคม ค.ศ. 2016')
})

it("texts sort in the Region's language, in English without one", () => {
  for (const [region, order] of [
    ['SE', 1],
    ['US', -1],
    ['SE', 1],
    [undefined, -1],
  ] as const) {
    useRegionFormats(region)
    expect(Math.sign(compareText('Öberg', 'Zebra')), region).toBe(order)
  }
})

it('a/p shows a or p in every region', () => {
  for (const region of ['JP', 'BG', 'TH', 'DE', 'US']) {
    useRegionFormats(region)
    expect(show(SERIAL, 'h:mm a/p'), region).toBe('2:24 p')
    expect(show(0.25, 'h:mm A/P'), region).toBe('6:00 A')
  }
})
