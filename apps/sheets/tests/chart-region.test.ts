// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Charts
import { afterEach, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { BarChart, ScatterChart } from '../src/renderer/WorkbookVisuals'
import {
  formatAxisValue,
  formatCategory,
  formatLabelValue,
  formatScatterTick,
} from '../src/renderer/workbook-visuals/chart-numbers'

afterEach(() => useRegionFormats(undefined))

const texts = (markup: string) =>
  [...markup.matchAll(/<text[^>]*>([^<]*)</g)].map((match) => match[1]!)

const column = () =>
  texts(
    renderToStaticMarkup(
      createElement(BarChart, {
        seriesList: [
          {
            name: 'Sales',
            categories: ['42438', '42439'],
            values: [1234.5, 2500],
            numberFormat: '#,##0.00',
          },
        ],
        categoryFormat: 'm/d/yyyy',
        isHorizontal: false,
        dataLabels: 'value',
      }),
    ),
  )

it("a chart's axis, labels and categories follow the Region", () => {
  useRegionFormats('DE')
  expect(column()).toEqual(
    expect.arrayContaining(['1.234,50', '2.500,00', '3.000,00', '9.3.2016', '10.3.2016']),
  )
  expect(formatAxisValue(1234567.25, undefined)).toBe('1.234.567,25')
  expect(formatLabelValue(1234.5, '#,##0.0 "€"', undefined)).toBe('1.234,5 €')
  expect(formatLabelValue(0.125, undefined, '0.0%')).toBe('12,5%')
  expect(formatCategory('42438', 'mmmm yyyy')).toBe('März 2016')
  expect(formatCategory('1.5', 'General')).toBe('1,5')
  expect(formatScatterTick(0.25, undefined)).toBe('0,25')
  const scatter = renderToStaticMarkup(
    createElement(ScatterChart, {
      seriesList: [{ name: 'y', categories: ['0.5', '1'], values: [1, 2] }],
    }),
  )
  expect(texts(scatter)).toContain('0,5')
})

it('a chart in en-US is as before', () => {
  expect(column()).toEqual(
    expect.arrayContaining(['1,234.50', '2,500.00', '3,000.00', '3/9/2016', '3/10/2016']),
  )
  expect(formatCategory('1.5', 'General')).toBe('1.5')
  // a format that hides the value hides its label
  expect(formatLabelValue(12, '[<20]"";0', undefined)).toBe('')
})

it('text categories stay as written', () => {
  useRegionFormats('DE')
  expect(formatCategory('1.5', undefined)).toBe('1.5')
  expect(formatCategory('v1.5', 'General')).toBe('v1.5')
})
