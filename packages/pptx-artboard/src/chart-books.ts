// SPDX-License-Identifier: Apache-2.0
// Which chart of the file a chart element is, and that chart's workbook, wherever the element
// is written (docs/spec/pptx-mapping.md, Chart workbooks).
import type { CanvasElement, ChartElement } from '@gladoffice/artboard/model'
import {
  chartBook,
  chartPartOf,
  cNvPrIdsInXml,
  putChartBook,
  type ChartBook,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import { chartMark, noChartBooks, type ChartBooks } from './chart'
import type { PptxBase } from './save-slides'
import { canonical } from './save-elements'
import { ownIdsXml } from './shape-ids'

/** A chart's data, apart from its look */
const dataOf = ({ chart }: ChartElement) =>
  canonical([chart.categories, chart.series.map((s) => [s.name, s.values])])

const chartsIn = (els: CanvasElement[]): ChartElement[] =>
  els.flatMap((el) =>
    el.type === 'chart' ? [el] : el.type === 'group' ? chartsIn(el.children) : [],
  )

/** The workbooks of the charts in `base`, read before the save changes anything in `opened` */
export function chartBooks(opened: OpenedPptx, base: PptxBase): ChartBooks {
  const byId = new Map<string, { book: ChartBook; data: string }>()
  const byMark = new Map<unknown, { book: ChartBook; data: string }[]>()
  for (const page of base.snapshot.pages) {
    const from = base.source.pages[page.id]
    const charts = chartsIn(page.elements)
    const slide = charts.length && opened.deck.slides.find((s) => s.path === from?.slide)
    if (!from || !slide) continue
    const frames = ownIdsXml(slide).match(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g) ?? []
    const byShape = new Map(frames.map((xml) => [[...cNvPrIdsInXml(xml)][0], xml]))
    for (const el of charts) {
      const spid = [from.children?.[el.id] ?? from.elements[el.id]].flat()[0]
      const frame = byShape.get(Number(spid))
      const part = frame && chartPartOf(opened.archive, slide.path, frame)
      if (!part) continue
      const held = { book: chartBook(opened.archive, part), data: dataOf(el) }
      byId.set(el.id, held)
      const mark = chartMark(el)
      byMark.set(mark, [...(byMark.get(mark) ?? []), held])
    }
  }
  return (el, chart) => {
    const data = dataOf(el)
    const mark = chartMark(el)
    // a copy the file has not got yet starts from the one it equals: another may have been edited
    const alike = mark === undefined ? [] : (byMark.get(mark) ?? [])
    const held = byId.get(el.id) ?? alike.find((h) => h.data === data) ?? alike[0]
    return held
      ? putChartBook(opened, chart, held.book, held.data === data)
      : noChartBooks(el, chart)
  }
}
