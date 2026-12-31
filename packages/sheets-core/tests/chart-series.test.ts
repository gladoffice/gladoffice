// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart series.
import { describe, expect, it } from 'vitest'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  ChartSeriesError,
  buildSeriesSet,
  seriesDataEdit,
  seriesDataProblem,
  type ChartRangeReader,
} from '../src/chart-series'

const CURRENT: ChartSeriesVisualState[] = [
  { name: 'one', categories: ['a', 'b'], values: [1, 2], color: '#FF0000' },
  {
    name: 'two',
    categories: ['a', 'b'],
    values: [8, 9],
    valuesRef: `'S'!$B$1:$B$2`,
    categoriesRef: `'S'!$A$1:$A$2`,
  },
]
const chart = { title: '', chartTypes: ['lineChart'], series: CURRENT }
const read: ChartRangeReader = async (range) => {
  if (range === CURRENT[1]!.valuesRef) return { vector: [3, 4], ref: range }
  if (range === CURRENT[1]!.categoriesRef) return { vector: ['a', 'b'], ref: range }
  return { vector: range.startsWith('A') ? ['x', 'y'] : [7, '8'], ref: `'S'!${range}` }
}
const name = (n: number) => `Series${n}`

describe('chart series', () => {
  it('keep the format of their categories in a new set, unless those are other cells', async () => {
    const dated = CURRENT.map((one) => ({ ...one, categoryFormat: 'd mmm' }))
    const rows = [{ source: 1, categoriesRange: 'A1:A2' }, { source: 1 }, { source: 0 }]
    const set = await buildSeriesSet(dated, rows, read, name)
    expect(set.map((one) => one.categoryFormat)).toEqual(['d mmm', 'd mmm', 'd mmm'])
    const other = await buildSeriesSet(dated, [{ source: 1, categoriesRange: 'A3:A4' }], read, name)
    expect(other[0]!.categoryFormat).toBeUndefined()
  })

  it('renames and repoints as series edits', async () => {
    const edit = await seriesDataEdit(
      CURRENT,
      { seriesData: [{ index: 1, name: 'Two', valuesRange: 'C1:C2' }] },
      read,
      name,
    )
    expect(edit).toEqual({
      series: [{ index: 1, name: 'Two', values: [7, 8], valuesRef: `'S'!C1:C2` }],
    })
  })

  it('adds and removes series as a full replacement', async () => {
    const edit = await seriesDataEdit(
      CURRENT,
      {
        seriesData: [
          { index: 0, remove: true },
          { index: 4, valuesRange: 'C1:C2', categoriesRange: 'A1:A2' },
        ],
      },
      read,
      name,
    )
    expect(edit).toEqual({
      seriesSet: [
        {
          name: 'two',
          values: [3, 4],
          categories: ['a', 'b'],
          valuesRef: `'S'!$B$1:$B$2`,
          categoriesRef: `'S'!$A$1:$A$2`,
        },
        {
          name: 'Series2',
          values: [7, 8],
          categories: ['x', 'y'],
          valuesRef: `'S'!C1:C2`,
          categoriesRef: `'S'!A1:A2`,
        },
      ],
    })
    const kept = await buildSeriesSet(CURRENT, [{ source: 0 }], read, name)
    expect(kept[0]).toMatchObject({ name: 'one', color: '#FF0000' })
  })

  it('a series inserted between plots follows its predecessor', async () => {
    const bars = { plot: 'barChart', secondaryAxis: true }
    const line = { plot: 'lineChart', secondaryAxis: false }
    const set = await buildSeriesSet(
      [
        { ...CURRENT[0]!, ...bars },
        { ...CURRENT[1]!, ...line },
      ],
      [{ source: 0 }, { source: null, valuesRange: 'C1:C2' }, { source: 1 }],
      read,
      name,
    )
    expect(set).toMatchObject([bars, { ...bars, values: [7, 8] }, line])
  })

  it('switches gaps with the values and refuses to truncate categories', async () => {
    const first = { ...CURRENT[0]!, blanks: [1], values: [1, 0] }
    const op = { switchRowColumn: true } as const
    const switched = await seriesDataEdit([first, CURRENT[1]!], op, read, name)
    expect(switched).toMatchObject({
      seriesSet: [{ values: [1, 3] }, { values: [0, 4], blanks: [0] }],
    })
    const wide = { ...first, categories: Array(25).fill('x') }
    expect(seriesDataProblem({ ...chart, series: [wide] }, op)).toContain('24 categories')
  })

  it('names the empty cells of a range, and forgets those of the range before', async () => {
    const gaps: ChartRangeReader = async (range) => ({
      vector: range === 'C1:C3' ? [7, null, ''] : [1, 0],
      ref: range,
    })
    const [old] = CURRENT
    const current = [{ ...old!, blanks: [0] }]
    const edit = (range: string) =>
      seriesDataEdit(current, { seriesData: [{ index: 0, valuesRange: range }] }, gaps, name)
    expect(await edit('C1:C3')).toEqual({
      series: [{ index: 0, values: [7, 0, 0], blanks: [1], valuesRef: 'C1:C3' }],
    })
    expect(await edit('B1:B2')).toEqual({
      series: [{ index: 0, values: [1, 0], valuesRef: 'B1:B2' }],
    })
    const [kept] = await buildSeriesSet(current, [{ source: 0 }], gaps, name)
    expect(kept!.blanks).toEqual([0])
  })

  it('refuses a new series without values and a chart without series', async () => {
    expect(seriesDataProblem(chart, { seriesData: [{ index: 2, name: 'x' }] })).toContain(
      'valuesRange',
    )
    expect(
      seriesDataProblem(chart, {
        seriesData: [
          { index: 0, remove: true },
          { index: 1, remove: true },
        ],
      }),
    ).toContain('at least one series')
    expect(
      seriesDataProblem(
        { ...chart, chartTypes: ['barChart', 'areaChart'] },
        { seriesData: [{ index: 0, remove: true }] },
      ),
    ).toContain('one plot')
    expect(seriesDataProblem(chart, { seriesData: [{ index: 1, name: 'x' }] })).toBeUndefined()
    await expect(buildSeriesSet(CURRENT, [], read, name)).rejects.toBeInstanceOf(ChartSeriesError)
    await expect(buildSeriesSet(CURRENT, [{ source: null }], read, name)).rejects.toMatchObject({
      code: 'needs-values',
    })
  })

  it('refuses a range that is not one row or column, or over 1,000 cells', () => {
    expect(seriesDataProblem(chart, { seriesData: [{ index: 0, valuesRange: 'B2:C3' }] })).toBe(
      'B2:C3 must be a single row or a single column of cells.',
    )
    expect(
      seriesDataProblem(chart, { seriesData: [{ index: 0, categoriesRange: 'A1:A1048576' }] }),
    ).toBe('A1:A1048576 covers more than 1000 cells.')
    expect(
      seriesDataProblem(chart, { seriesData: [{ index: 0, valuesRange: 'B1:B1000' }] }),
    ).toBeUndefined()
  })
})
