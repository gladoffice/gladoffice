// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Format Cells parity: the dock's editChart.switchRowColumn is
// the ribbon's Switch Row/Column (transposeChartSeries) as a whole new series set.
import { expect, it } from 'vitest'
import type { EditChartOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { buildAiChartEdit } from '../src/renderer/visual-actions'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const chartState = (chartTypes: string[]) =>
  ({
    file: {
      visuals: [
        {
          id: 'visual-1',
          chartPath: 'xl/charts/chart1.xml',
          chart: {
            chartTypes,
            series: [
              { name: 'q1', categories: ['North', 'South'], values: [1, 2] },
              { name: 'q2', categories: ['North', 'South'], values: [3, 4] },
            ],
          },
        },
      ],
    },
    editJournal: { visualAdds: [] },
  }) as unknown as LazyWorkbookState

const op = {
  op: 'edit_chart',
  chartPath: 'xl/charts/chart1.xml',
  switchRowColumn: true,
} as EditChartOperation

it('editChart switchRowColumn swaps series and categories', async () => {
  const edit = await buildAiChartEdit({} as never, chartState(['barChart']), null, op)
  expect(edit.seriesSet).toEqual([
    { name: 'North', values: [1, 3], categories: ['q1', 'q2'] },
    { name: 'South', values: [2, 4], categories: ['q1', 'q2'] },
  ])
})

it('editChart switchRowColumn refuses a combo chart', async () => {
  await expect(
    buildAiChartEdit({} as never, chartState(['barChart', 'lineChart']), null, op),
  ).rejects.toThrow('combo chart')
})
