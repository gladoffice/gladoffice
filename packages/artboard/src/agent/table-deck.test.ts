// SPDX-License-Identifier: Apache-2.0
// A table as chart slides (docs/spec/conversions.md, 13).
import { parseCsv } from '@gladoffice/platform/table-records'
import { describe, expect, it } from 'vitest'
import { tableDeck } from './table-deck'

const charts = (csv: string) =>
  tableDeck(parseCsv(csv), 'Sales')!.pages.flatMap((page) =>
    page.elements.flatMap((el) => (el.type === 'chart' ? [el.chart] : [])),
  )
const titles = (csv: string) =>
  tableDeck(parseCsv(csv), 'Sales')!.pages.map((page) =>
    page.elements.flatMap((el) => (el.type === 'text' ? [el.text] : [])),
  )

describe('a table as chart slides', () => {
  it('columns of a like size share a chart, others have their own', () => {
    const csv = 'Region,Plan,Actual,Staff\nNorth,"1,200",1300,4\nSouth,900,850,3'
    expect(titles(csv)).toEqual([['Sales'], ['Plan, Actual'], ['Staff']])
    const [money, staff] = charts(csv)
    expect(money).toMatchObject({
      type: 'column',
      categories: ['North', 'South'],
      series: [
        { name: 'Plan', values: [1200, 900] },
        { name: 'Actual', values: [1300, 850] },
      ],
      legend: 'bottom',
    })
    expect(staff).toMatchObject({ legend: 'none', series: [{ name: 'Staff', values: [4, 3] }] })
  })

  it('years, dates and quarters are a line', () => {
    expect(charts('Year,Visitors\n2024,10\n2025,12\n2026,19')[0]).toMatchObject({
      type: 'line',
      categories: ['2024', '2025', '2026'],
    })
    expect(charts('When,Rain\n2026-01-02,1\n2026-01-03,2')[0]!.type).toBe('line')
    expect(charts('Quarter,Rain\nQ1 2026,1\nQ2 2026,2')[0]!.type).toBe('line')
  })

  it('shares of one whole are a doughnut', () => {
    expect(charts('Source,Share\nSun,45%\nWind,35%\nGas,20%')[0]!.type).toBe('doughnut')
    expect(charts('Source,Growth\nSun,45%\nWind,3%\nGas,20%')[0]!.type).toBe('column')
  })

  it('a long table shows its largest rows and says how many of all', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `Town ${i},${i * 10}`).join('\n')
    const [chart] = charts(`Town,People\n${rows}`)
    expect(chart).toMatchObject({ type: 'bar' })
    expect(chart!.categories).toHaveLength(10)
    // the first category is drawn at the bottom
    expect(chart!.categories.at(-1)).toBe('Town 29')
    expect(titles(`Town,People\n${rows}`)[1]).toEqual(['People', '10 / 30'])
  })

  it('reads decimal commas, currency and negative numbers, and leaves row numbers out', () => {
    const csv = 'Id;Item;Price;Change\n1;Tea;€ 1.234,50;-3,5\n2;Ink;€ 12,00;(2)'
    expect(titles(csv).slice(1)).toEqual([['Price (€)'], ['Change']])
    expect(charts(csv)[0]!.categories).toEqual(['Tea', 'Ink'])
    expect(charts(csv).map((c) => c.series[0]!.values)).toEqual([
      [1234.5, 12],
      [-3.5, -2],
    ])
  })

  it('a column of several currencies names none of them', () => {
    const csv = 'Item,Price\nTea,"€1,200"\nInk,$900'
    expect(titles(csv)[1]).toEqual(['Price'])
    expect(charts(csv)[0]!.series[0]!.name).toBe('Price')
  })

  it('row keys label the rows when the words beside them repeat', () => {
    const csv = 'Order ID,Amount,Status\nA-1,10,Paid\nA-2,20,Paid\nA-3,15,Open'
    expect(charts(csv)[0]!.categories).toEqual(['A-1', 'A-2', 'A-3'])
  })

  it('percent labels keep the decimals of the data, the axis one at most', () => {
    expect(charts('Town,Growth\nLyon,33.3333%\nNice,5%')[0]).toMatchObject({
      dataLabelFmt: '0.0000"%"',
      valAxisFmt: '0.0"%"',
    })
  })

  it('a row of totals is not a category', () => {
    const towns = 'Town,People,Area\nLyon,5,2\nNice,3,1\nPau,2,1'
    expect(charts(`${towns}\nAll,10,4`)[0]!.categories).toEqual(['Lyon', 'Nice', 'Pau'])
    // one column alone may add up by chance
    expect(charts(`${towns}\nMetz,10,7`)[0]!.categories).toHaveLength(4)
    const shares = charts('Source,Share\nSun,10%\nSea,20%\nGas,20%\nWind,50%')[0]!
    expect([shares.type, shares.categories.length]).toEqual(['doughnut', 4])
  })

  it('a record longer than a chart holds shows its newest rows and says so', () => {
    const csv = Array.from({ length: 1095 }, (_, i) => `${2000 + (i % 100)}-01-01,${i}`).join('\n')
    const [chart] = charts(`Day,Sales\n${csv}`)
    expect([chart!.type, chart!.categories.length]).toEqual(['line', 1000])
    expect(chart!.series[0]!.values.at(-1)).toBe(1094)
    expect(titles(`Day,Sales\n${csv}`)[1]).toEqual(['Sales', '1000 / 1095'])
  })

  it('columns filled in other rows have their own charts, without made-up zeros', () => {
    expect(charts('Town,A,B\nLyon,,5\nNice,3,4').map((c) => c.categories)).toEqual([
      ['Nice'],
      ['Lyon', 'Nice'],
    ])
    expect(charts('T;Rate\na;1,2345\nb;2,3456')[0]!.series[0]!.values).toEqual([1.2345, 2.3456])
  })

  it('a table without numbers has no slides', () => {
    expect(tableDeck(parseCsv('Name,Town\nAna,Lyon'), 'x')).toBeNull()
    expect(tableDeck([], 'x')).toBeNull()
  })
})
