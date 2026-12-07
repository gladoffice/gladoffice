// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart series: editChart.seriesData renames, repoints, adds and
// removes series headless, as the editor's Select Data does.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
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

const chartXml = (path: string) => strFromU8(unzipSync(readFileSync(path))['xl/charts/chart1.xml']!)
const seriesNames = (xml: string) =>
  [...xml.matchAll(/<c:ser>[\s\S]*?<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/g)].map((m) => m[1])

describe('editChart seriesData', () => {
  it('editChart repoints, adds and removes series headless', async () => {
    const out = await book(tempDir())
    const added = await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])
    expect(added.code, added.stdout).toBe(0)
    expect(seriesNames(chartXml(out))).toEqual(['q1', 'q2'])

    // repoint and rename series 1 at column D
    const repointed = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'visual-1',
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
        chartPath: 'visual-1',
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
      { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 5, name: 'X' }] },
    ])
    expect(noValues.code).toBe(1)
    expect(noValues.json().message).toContain('valuesRange')
    const none = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'visual-1',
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
        { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 0, valuesRange: range }] },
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
      { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 1, valuesRange: 'C2:C4' }] },
      { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 1, name: 'Second' }] },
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
      { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 0, valuesRange: 'D2:D4' }] },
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
      { op: 'editChart', chartPath: 'visual-1', seriesData: [{ index: 0, valuesRange: 'E2:E4' }] },
    ])
    expect(r.code, r.stdout).toBe(1)
    expect(r.json().message).toContain('E3')
    expect(r.json().message).toContain('#DIV/0!')
    expect(chartXml(out)).not.toContain('$E$2')
  })
})

it('editChart switchRowColumn makes the categories series, as the ribbon does', async () => {
  const out = await book(tempDir())
  expect(
    (await apply(out, [{ op: 'addChart', chartType: 'column', dataRange: 'A1:C4' }])).code,
  ).toBe(0)
  const r = await apply(out, [{ op: 'editChart', chartPath: 'visual-1', switchRowColumn: true }])
  expect(r.code, r.stdout).toBe(0)
  const xml = chartXml(out)
  expect(seriesNames(xml)).toEqual(['North', 'South', 'West'])
  expect(xml).toContain('<c:v>q2</c:v>')
  const both = await apply(out, [
    {
      op: 'editChart',
      chartPath: 'visual-1',
      switchRowColumn: true,
      seriesData: [{ index: 0, name: 'X' }],
    },
  ])
  expect(both.code).toBe(1)
  expect(both.json().message).toContain('not both')
})
