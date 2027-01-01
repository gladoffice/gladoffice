// SPDX-License-Identifier: Apache-2.0
import { expect, it, describe } from 'vitest'
import { parseChartXml } from '../../src/chart'
import {
  addChart,
  buildChartSpaceXml,
  createBlankPptx,
  editChartElement,
  openPptx,
  savePptx,
} from '../../src/glad'

describe('chart text options', () => {
  it('writes the chart text size, colour and typeface as the chart space txPr', () => {
    const xml = buildChartSpaceXml({
      kind: 'bar',
      categories: ['Q1', 'Q2'],
      series: [{ name: 'S', values: [1, 2] }],
      offset: { x: 0, y: 0, cx: 1, cy: 1 },
      defaultTextPt: 16,
      defaultTextColor: '#16302B',
      fontFamily: 'Georgia',
    })
    expect(xml).toMatch(
      /<\/c:chart><c:txPr>.*sz="1600".*16302B.*typeface="Georgia".*<\/c:txPr><\/c:chartSpace>/,
    )
    const m = parseChartXml(xml)!
    expect(m.defaultTextPt).toBe(16)
    expect(m.defaultTextColor?.toUpperCase()).toBe('#16302B')
    expect(m.fontFamily).toBe('Georgia')
  })

  it('keeps the text through an edit that sets something else, and after a save', async () => {
    const opened = await openPptx(await createBlankPptx())
    const { elementId } = addChart(opened, 0, {
      kind: 'line',
      categories: ['A', 'B'],
      series: [{ name: 'S', values: [1, 2] }],
      offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
      defaultTextColor: '#16302B',
      fontFamily: 'Georgia',
    })!
    expect(editChartElement(opened, 0, elementId, { defaultTextPt: 16 })).toBe(true)
    expect(editChartElement(opened, 0, elementId, { title: 'Sales' })).toBe(true)
    const again = await openPptx(await savePptx(opened))
    const el = again.deck.slides[0]!.elements.at(-1)!
    if (el.type !== 'chart') throw new Error(el.type)
    expect(el.chart).toMatchObject({
      title: 'Sales',
      defaultTextPt: 16,
      defaultTextColor: '#16302B',
      fontFamily: 'Georgia',
    })
  })

  it.each(['pie', 'doughnut'] as const)(
    'the scheme colours of a %s are its slices, and a later scheme recolours them',
    async (kind) => {
      const opened = await openPptx(await createBlankPptx())
      const { elementId } = addChart(opened, 0, {
        kind,
        categories: ['A', 'B', 'C'],
        series: [{ name: 'S', values: [1, 2, 3] }],
        offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
        colorScheme: ['#112233', '#445566'],
      })!
      const slices = async () => {
        const el = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.at(-1)!
        if (el.type !== 'chart') throw new Error(el.type)
        return el.chart.series[0]!.pointColors
      }
      expect(await slices()).toEqual(['#112233', '#445566', '#112233'])
      const recolour = { colorScheme: ['#AA0000'], pointColors: { 0: { 1: '#00BB00' } } }
      expect(editChartElement(opened, 0, elementId, recolour)).toBe(true)
      expect(await slices()).toEqual(['#AA0000', '#00BB00', '#AA0000'])
    },
  )

  it('a scheme given with switched rows and columns colours the slices of the new rings', async () => {
    const opened = await openPptx(await createBlankPptx())
    const { elementId } = addChart(opened, 0, {
      kind: 'doughnut',
      categories: ['A', 'B', 'C'],
      series: [
        { name: 'S', values: [1, 2, 3] },
        { name: 'T', values: [4, 5, 6] },
      ],
      offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
    })!
    const look = { colorScheme: ['#AA0000', '#0000AA'], switchRowCol: true }
    expect(editChartElement(opened, 0, elementId, look)).toBe(true)
    const el = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.at(-1)!
    if (el.type !== 'chart') throw new Error(el.type)
    const ring = ['#AA0000', '#0000AA']
    expect(el.chart.series.map((s) => s.pointColors)).toEqual([ring, ring, ring])
  })

  it.each([
    { title: 'T' },
    { kind: 'line' as const },
    { legendPos: 'r' as const },
    { dataLabels: true },
    { gapWidthPct: 33 },
    { valAxisTitle: 'V' },
    { categories: ['q', 'r'] },
    { series: [{ name: 'x', values: [30, 40] }] },
    { pointColors: { 0: { 0: '#FF0000' } } },
  ])('a second edit in a session keeps the first, %o', async (first) => {
    const edited = async (reopen: boolean) => {
      let opened = await openPptx(await createBlankPptx())
      addChart(opened, 0, {
        kind: 'bar',
        categories: ['a', 'b'],
        series: [{ name: 's', values: [1, 2] }],
        offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
      })
      const chart = () => {
        const el = opened.deck.slides[0]!.elements.at(-1)!
        if (el.type !== 'chart') throw new Error(el.type)
        return el
      }
      const plain = structuredClone(chart().chart)
      expect(editChartElement(opened, 0, chart().id, first)).toBe(true)
      expect(chart().chart).not.toEqual(plain)
      if (reopen) opened = await openPptx(await savePptx(opened))
      expect(editChartElement(opened, 0, chart().id, { defaultTextPt: 20 })).toBe(true)
      opened = await openPptx(await savePptx(opened))
      return chart().chart
    }
    expect(await edited(false)).toEqual(await edited(true))
  })
})
