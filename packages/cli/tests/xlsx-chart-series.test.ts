// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart series: editChart.seriesData renames, repoints, adds and
// removes series headless, as the editor's Select Data does.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { buildChartXml } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const DATA = [
  ['region', 'q1', 'q2', 'q3'],
  ['North', 120, 150, 170],
  ['South', 80, 95, 99],
  ['West', 200, 210, 230],
]

async function book(dir: string): Promise<string> {
  const table = join(dir, 'sales.json')
  writeFileSync(table, JSON.stringify(DATA))
  const out = join(dir, 'sales.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

async function apply(path: string, ops: unknown[]) {
  const file = join(path, '..', `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json'])
}

const chartPath = 'xl/charts/chart1.xml'
const chartXml = (path: string) => strFromU8(unzipSync(readFileSync(path))[chartPath]!)
const edit = { op: 'editChart', chartPath }
async function combo() {
  const out = await book(tempDir())
  const made = await apply(out, [{ op: 'addChart', chartType: 'combo', dataRange: 'A1:C4' }])
  expect(made.code, made.stdout).toBe(0)
  return out
}
const srgb = (xml: string) =>
  [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map(
    (m) => m[0].match(/srgbClr val="(\w{6})"/)?.[1],
  )

describe('chart colours', () => {
  it('addChart and editChart take colors, and the older names mean the same', async () => {
    for (const name of ['colors', 'colorScheme', 'palette', 'seriesColors']) {
      const out = await book(tempDir())
      const colors = ['#AA1122', '#1122AA']
      const op = { op: 'addChart', chartType: 'bar', dataRange: 'A1:D4', [name]: colors }
      const made = await apply(out, [op])
      expect(made.code, made.stdout).toBe(0)
      expect(srgb(chartXml(out)), name).toEqual(['AA1122', '1122AA', 'AA1122'])
      const changed = await apply(out, [{ ...edit, [name]: { 1: '#00FF00' } }])
      expect(changed.code, changed.stdout).toBe(0)
      expect(srgb(chartXml(out)), name).toEqual(['AA1122', '00FF00', 'AA1122'])
    }
  })

  it("a pie's colors are its slices'", async () => {
    const out = await book(tempDir())
    const colors = ['#AA1122', '#1122AA', '#22AA11']
    const made = await apply(out, [
      { op: 'addChart', chartType: 'pie', dataRange: 'A1:B4', colors },
    ])
    expect(made.code, made.stdout).toBe(0)
    const slices = () =>
      [...chartXml(out).matchAll(/<c:dPt>[\s\S]*?srgbClr val="(\w{6})"/g)].map((m) => m[1])
    expect(slices()).toEqual(['AA1122', '1122AA', '22AA11'])
    const changed = await apply(out, [{ ...edit, colors: { 0: '#000000' } }])
    expect(changed.code, changed.stdout).toBe(0)
    expect(slices()).toEqual(['000000', '1122AA', '22AA11'])
    // editChart's own seriesColors stays the series' colour
    const whole = await apply(out, [{ ...edit, seriesColors: { 0: '#FF0000' } }])
    expect(whole.code, whole.stdout).toBe(0)
    expect(slices()).toEqual(['000000', '1122AA', '22AA11'])
    expect(chartXml(out)).toMatch(/<c:ser>(?:(?!<c:dPt>)[\s\S])*srgbClr val="FF0000"/)
  })
})

function setChart(out: string, xml: string) {
  const zip = unzipSync(readFileSync(out))
  zip[chartPath] = strToU8(xml)
  writeFileSync(out, zipSync(zip))
}
const seriesNames = (xml: string) =>
  [...xml.matchAll(/<c:ser>[\s\S]*?<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/g)].map((m) => m[1])

it('addChart over dates saves them as numbers, in the format of their cells', async () => {
  const out = await book(tempDir())
  const cells = [45351, 45352, 45353].map((value, at) => ({
    op: 'setCell',
    address: `A${at + 2}`,
    value,
  }))
  const format = { op: 'formatRange', range: 'A2:A4', format: { numberFormat: 'd mmm' } }
  const chart = { op: 'addChart', chartType: 'column', dataRange: 'A1:B4', columns: ['A', 'B'] }
  for (const ops of [[{ op: 'setCell', address: 'A1', value: '' }, ...cells, format], [chart]]) {
    const result = await apply(out, ops)
    expect(result.code, result.stdout).toBe(0)
  }
  // in a later batch the format is only in the file: the chart leaves it to the cells
  expect(chartXml(out)).toMatch(
    /<c:cat><c:numRef><c:f>[^<]*<\/c:f><c:numCache><c:ptCount val="3"\/><c:pt idx="0"><c:v>45351</,
  )
})

describe('editChart seriesData', () => {
  it('switches a combo using cells changed in the same batch', async () => {
    const out = await combo()
    const result = await apply(out, [
      { op: 'setCell', address: 'B2', value: 987 },
      { ...edit, switchRowColumn: true },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(chartXml(out)).toContain('<c:pt idx="0"><c:v>987</c:v>')
  })

  it('refuses to switch a combo with unequal series lengths', async () => {
    const out = await combo()
    const before = readFileSync(out)
    const result = await apply(out, [
      { ...edit, seriesData: [{ index: 0, valuesRange: 'B2:B3', categoriesRange: 'A2:A3' }] },
      { ...edit, switchRowColumn: true },
    ])
    expect(result.json().message).toContain('same length')
    expect(readFileSync(out)).toEqual(before)
  })

  it('reads and edits a secondary axis combo in the default namespace', async () => {
    const out = await combo()
    const xml = chartXml(out)
      .replace('xmlns:c=', 'xmlns=')
      .replaceAll(/<(\/?)c:/g, '<$1')
      .replace(/<catAx><axId val="100000003"\/>.*?<\/catAx>/, '')
      .replaceAll('100000003', '100000001')
      .replace('<tx><v>q2</v></tx>', '<tx><strRef><f>sales!C1</f></strRef></tx>')
    setChart(out, xml)
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.json().detail.features.charts[0].seriesPlots[1].secondaryAxis).toBe(true)
    const result = await apply(out, [
      { ...edit, seriesData: [{ index: 2, name: 'Third', valuesRange: 'D2:D4' }] },
    ])
    expect(result.code, result.stdout).toBe(0)
    const line = chartXml(out).split('<c:lineChart>')[1]!
    expect(seriesNames(line)).toEqual(['q2', 'Third'])
    expect(line).toContain('!C1</c:f>')
    expect(line).toContain('<c:axId val="100000001"/><c:axId val="100000004"/></c:lineChart>')
  })

  it('adds and removes lines on the secondary axis and keeps untouched series on rename', async () => {
    const out = await combo()
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.json().detail.features.charts[0].seriesPlots).toEqual([
      { plot: 'barChart', secondaryAxis: false },
      { plot: 'lineChart', secondaryAxis: true },
    ])
    const line = chartXml(out).match(/<c:ser>.*?<\/c:ser>/g)![1]!
    await apply(out, [{ ...edit, seriesData: [{ index: 0, name: 'First' }] }])
    expect(chartXml(out)).toContain(line)
    const added = await apply(out, [
      { ...edit, seriesData: [{ index: 2, name: 'Third', valuesRange: 'D2:D4' }] },
    ])
    expect(added.code, added.stdout).toBe(0)
    const xml = chartXml(out)
    expect(seriesNames(xml.split('<c:lineChart>')[1]!)).toEqual(['q2', 'Third'])
    expect(xml).toContain('<c:axId val="100000004"/></c:lineChart>')
    await apply(out, [{ ...edit, seriesData: [{ index: 1, remove: true }] }])
    expect(seriesNames(chartXml(out))).toEqual(['First', 'Third'])
    expect(chartXml(out)).toContain('$D$2:$D$4')
  })

  it('switches a combo on one axis using the current series', async () => {
    const out = await combo()
    const categories = ['A', 'B', 'C']
    setChart(
      out,
      buildChartXml({
        chartType: 'combo',
        title: 'Sales',
        series: [
          { name: 'Bars', categories, values: [1, 2, 3], plot: 'barChart' },
          { name: 'Line', categories, values: [4, 5, 6], plot: 'lineChart' },
        ],
      }).replace('<c:axPos val="l"/>', '<c:axPos val="r"/>'),
    )
    const switched = await apply(out, [
      { ...edit, seriesData: [{ index: 1, name: 'Target' }] },
      { ...edit, switchRowColumn: true },
    ])
    expect(switched.code, switched.stdout).toBe(0)
    const xml = chartXml(out)
    expect(xml.match(/<c:valAx>/g)).toHaveLength(1)
    expect(seriesNames(xml.split('<c:lineChart>')[1]!)).toEqual(['B', 'C'])
    expect(xml).toContain('<c:v>Target</c:v>')
    expect(xml).toContain('<c:pt idx="1"><c:v>6</c:v>')
  })

  it('refuses to rebuild a combo with error bars', async () => {
    const out = await combo()
    setChart(out, chartXml(out).replace('<c:cat>', '<c:errBars/><c:cat>'))
    const before = readFileSync(out)
    const result = await apply(out, [{ ...edit, seriesData: [{ index: 1, remove: true }] }])
    expect(result.json().message).toContain('one plot')
    expect(readFileSync(out)).toEqual(before)
  })

  it('a pending trendline blocks Switch Row/Column', async () => {
    const out = await combo()
    const result = await apply(out, [
      { ...edit, trendlines: { '0': 'linear' } },
      { ...edit, switchRowColumn: true },
    ])
    expect(result.json().message).toContain('one plot')
  })

  it('editChart repoints, adds and removes series headless', async () => {
    const out = await book(tempDir())
    const added = await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])
    expect(added.code, added.stdout).toBe(0)
    expect(seriesNames(chartXml(out))).toEqual(['q1', 'q2'])

    // repoint and rename series 1 at column D
    const repointed = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [{ index: 1, name: 'Q3', valuesRange: 'D2:D4' }],
      },
    ])
    expect(repointed.code, repointed.stdout).toBe(0)
    let xml = chartXml(out)
    expect(seriesNames(xml)).toEqual(['q1', 'Q3'])
    expect(xml).toContain('$D$2:$D$4')
    expect(xml).toContain('<c:v>230</c:v>')

    // remove series 0 and add a new one from column C
    const reshaped = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [
          { index: 0, remove: true },
          { index: 2, name: 'Q2 again', valuesRange: 'C2:C4', categoriesRange: 'A2:A4' },
        ],
      },
    ])
    expect(reshaped.code, reshaped.stdout).toBe(0)
    xml = chartXml(out)
    expect(seriesNames(xml)).toEqual(['Q3', 'Q2 again'])
    expect(xml).toContain('$C$2:$C$4')
    expect(xml).toContain('<c:v>West</c:v>')

    // a new series without values, and removing every series, are refused
    const noValues = await apply(out, [
      { op: 'editChart', chartPath: 'xl/charts/chart1.xml', seriesData: [{ index: 5, name: 'X' }] },
    ])
    expect(noValues.code).toBe(1)
    expect(noValues.json().message).toContain('valuesRange')
    const none = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [
          { index: 0, remove: true },
          { index: 1, remove: true },
        ],
      },
    ])
    expect(none.code).toBe(1)
    expect(none.json().message).toContain('at least one series')
  })

  it('refuses a series range of two rows and columns, or a whole column', async () => {
    const out = await book(tempDir())
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])).code,
    ).toBe(0)
    for (const [range, problem] of [
      ['B2:C3', 'single row or a single column'],
      ['D1:D1048576', 'more than 1000 cells'],
    ]) {
      const r = await apply(out, [
        {
          op: 'editChart',
          chartPath: 'xl/charts/chart1.xml',
          seriesData: [{ index: 0, valuesRange: range }],
        },
      ])
      expect(r.code).toBe(1)
      expect(r.json().message).toContain(problem)
    }
  })

  it('a later editChart sees a series added earlier in the batch', async () => {
    const out = await book(tempDir())
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:B4' }])).code,
    ).toBe(0)
    const r = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [{ index: 1, valuesRange: 'C2:C4' }],
      },
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [{ index: 1, name: 'Second' }],
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(seriesNames(chartXml(out))).toEqual(['q1', 'Second'])
  })

  it('a formula set in the same batch is refused as a series value, never written as 0', async () => {
    const out = await book(tempDir())
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:B4' }])).code,
    ).toBe(0)
    const r = await apply(out, [
      { op: 'setFormula', address: 'D2', formula: '=2+3' },
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [{ index: 0, valuesRange: 'D2:D4' }],
      },
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('D2')
    expect(chartXml(out)).not.toContain('$D$2')
  })

  it('a formula error is refused as a series value, never written as 0', async () => {
    const out = await book(tempDir())
    const made = await apply(out, [
      { op: 'addChart', chartType: 'line', dataRange: 'A1:B4' },
      { op: 'setFormula', address: 'E3', formula: '=1/0' },
    ])
    expect(made.code, made.stdout).toBe(0)
    const r = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesData: [{ index: 0, valuesRange: 'E2:E4' }],
      },
    ])
    expect(r.code, r.stdout).toBe(1)
    expect(r.json().message).toContain('E3')
    expect(r.json().message).toContain('#DIV/0!')
    expect(chartXml(out)).not.toContain('$E$2')
  })
})
