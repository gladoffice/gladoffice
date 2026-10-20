// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { checkCharts } from '../tools/lib/item-checks'

describe('chart styles', () => {
  test('ten options that pass the checker', () => {
    const options = readJson<ItemOption<unknown>[]>('data/items/charts.json')
    expect(options).toHaveLength(10)
    const bad: string[] = []
    for (const o of options) checkCharts(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
  })

  test('the checker enforces the chart field ranges', () => {
    const bad: string[] = []
    checkCharts(
      {
        seriesRoles: ['primary', 'pink'],
        lineWidth: 30,
        barRadius: 0.8,
        gridlines: true,
        gridRole: 'line',
        fontRole: 'text',
        fontSize: 6,
        dataLabels: false,
        marker: 'triangle',
      },
      (m) => bad.push(m),
    )
    expect(bad).toEqual([
      'seriesRoles: pink is not a colour role',
      'lineWidth out of 0.5–24',
      'barRadius out of 0–0.5',
      'fontSize out of 8–120',
      'unknown marker triangle',
    ])
  })
})
