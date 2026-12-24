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
})
