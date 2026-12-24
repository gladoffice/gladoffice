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

const series = (name: string, values: number[], color?: string): ChartSeriesVisualState => ({
  name,
  categories: ['a', 'b'],
  values,
  valuesRef: `'S'!$B$1:$B$2`,
  categoriesRef: `'S'!$A$1:$A$2`,
  ...(color ? { color } : {}),
})
const CURRENT = [series('one', [1, 2], '#FF0000'), series('two', [3, 4])]
const read: ChartRangeReader = async (range) => ({
  vector: range.startsWith('A') ? ['x', 'y'] : [7, '8'],
  ref: `'S'!${range}`,
})
const name = (n: number) => `Series${n}`

describe('chart series', () => {
  it('renames and repoints as series edits', async () => {
    const edit = await seriesDataEdit(
      CURRENT,
      [{ index: 1, name: 'Two', valuesRange: 'C1:C2' }],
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
      [
        { index: 0, remove: true },
        { index: 4, valuesRange: 'C1:C2', categoriesRange: 'A1:A2' },
      ],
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

  it('names the empty cells of a range, and forgets those of the range before', async () => {
    const gaps: ChartRangeReader = async (range) => ({
      vector: range === 'C1:C3' ? [7, null, ''] : [1, 0],
      ref: range,
    })
    const [old] = CURRENT
    const current = [{ ...old!, blanks: [0] }]
    const edit = (range: string) =>
      seriesDataEdit(current, [{ index: 0, valuesRange: range }], gaps, name)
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
    expect(seriesDataProblem(2, ['lineChart'], [{ index: 2, name: 'x' }])).toContain('valuesRange')
    expect(
      seriesDataProblem(
        2,
        ['lineChart'],
        [
          { index: 0, remove: true },
          { index: 1, remove: true },
        ],
      ),
    ).toContain('at least one series')
    expect(seriesDataProblem(2, ['barChart', 'lineChart'], [{ index: 0, remove: true }])).toContain(
      'one plot',
    )
    expect(seriesDataProblem(2, ['lineChart'], [{ index: 1, name: 'x' }])).toBeUndefined()
    await expect(buildSeriesSet(CURRENT, [], read, name)).rejects.toBeInstanceOf(ChartSeriesError)
    await expect(buildSeriesSet(CURRENT, [{ source: null }], read, name)).rejects.toMatchObject({
      code: 'needs-values',
    })
  })

  it('refuses a range that is not one row or column, or over 1,000 cells', () => {
    expect(seriesDataProblem(2, ['lineChart'], [{ index: 0, valuesRange: 'B2:C3' }])).toBe(
      'B2:C3 must be a single row or a single column of cells.',
    )
    expect(
      seriesDataProblem(2, ['lineChart'], [{ index: 0, categoriesRange: 'A1:A1048576' }]),
    ).toBe('A1:A1048576 covers more than 1000 cells.')
    expect(
      seriesDataProblem(2, ['lineChart'], [{ index: 0, valuesRange: 'B1:B1000' }]),
    ).toBeUndefined()
  })
})
