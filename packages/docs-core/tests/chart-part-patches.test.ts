// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from 'node:fs'
import { parseChartPartXml, parseDocx } from '@gladoffice/docx-engine'
import { fromBase64 } from '@gladoffice/platform/base64'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { chartPartPatches } from '../src/chart-part-patches'

it('chartPartPatches patches the chart part and its workbook', async () => {
  const bytes = readFileSync(new URL('../../../fixtures/docs/30-charts.docx', import.meta.url))
  const parsed = await parseDocx(new Uint8Array(bytes))
  const partPath = 'word/charts/chart1.xml'
  const result = await chartPartPatches(parsed, [
    {
      partPath,
      patch: {
        title: 'Revised output',
        categories: ['London'],
        series: [{ name: 'Forecast', values: [123.5] }],
      },
    },
  ])
  const chart = parseChartPartXml(result.partXml![partPath]!, partPath)!
  expect(chart.title).toBe('Revised output')
  expect(chart.categories[0]).toBe('London')
  expect(chart.series[0]).toMatchObject({ name: 'Forecast' })
  expect(chart.series[0]!.values[0]).toBe(123.5)
  const workbook = result.partBinary!['word/embeddings/Microsoft_Excel_Worksheet1.xlsx']!
  const sheet = strFromU8(unzipSync(fromBase64(workbook))['xl/worksheets/sheet1.xml']!)
  expect(sheet).toContain('>London</t>')
  expect(sheet).toContain('>Forecast</t>')
  expect(sheet).toContain('<c r="B2"><v>123.5</v></c>')
  expect(await chartPartPatches(parsed, [])).toEqual({})
})
