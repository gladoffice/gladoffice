// SPDX-License-Identifier: Apache-2.0
// Which chart of the file a chart element is, and that chart's workbook, wherever the element
// is written (docs/spec/pptx-mapping.md, Chart workbooks).
import type { CanvasElement, ChartElement } from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import {
  chartBook,
  chartPartOf,
  cNvPrIdsInXml,
  putChartBook,
  removeRelationshipAndCollectOwnedTarget,
  type ChartBook,
  type OpenedPptx,
  type Slide,
} from '@gladoffice/pptx-engine'
import { broughtBook } from './carried'
import { chartMark, noChartBooks, type ChartBooks } from './chart'
import type { PptxBase } from './save-slides'
import { canonical } from './save-compare'
import { ownIdsXml } from './shape-ids'

/** A chart's data, apart from its look */
const dataOf = ({ chart }: ChartElement) =>
  canonical([chart.categories, chart.series.map((s) => [s.name, s.values])])

/** An element that is a graphic frame of the file: the frame's XML and its slide */
type Framed = { el: CanvasElement; frame: string; slide: Slide }

/** The charts and pictures in `base` that are graphic frames of its file */
export function* framesIn(opened: OpenedPptx, base: PptxBase): Generator<Framed> {
  for (const page of base.snapshot.pages) {
    const from = base.source.pages[page.id]
    const els: CanvasElement[] = []
    forEachElement(page, (el) => void (/^(chart|image)$/.test(el.type) && els.push(el)))
    const slide = els.length && opened.deck.slides.find((s) => s.path === from?.slide)
    if (!from || !slide) continue
    const frames = ownIdsXml(slide).match(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g) ?? []
    const byShape = new Map(frames.map((xml) => [[...cNvPrIdsInXml(xml)][0], xml]))
    for (const el of els) {
      const spid = [from.children?.[el.id] ?? from.elements[el.id]].flat()[0]
      const frame = byShape.get(Number(spid))
      if (frame) yield { el, frame, slide }
    }
  }
}

/** A chart's workbook, the data it had with it and the chart's description */
export type HeldBook = { book: ChartBook; data: string; descr?: string }

export function heldBook(opened: OpenedPptx, { el, frame, slide }: Framed): HeldBook | undefined {
  const part = el.type === 'chart' && chartPartOf(opened.archive, slide.path, frame)
  if (!part) return undefined
  // Earlier saves left the editing mark in the chart description.
  const descr = /<p:cNvPr\b[^>]*?\sdescr="(?!aislides-)([^"]*)"/.exec(frame)?.[1]
  return { book: chartBook(opened.archive, part), data: dataOf(el), descr }
}

/** The workbooks of the charts in `base`, read before the save changes anything in `opened`, and
 * those that charts brought from another deck. `firsts` gets the charts whose data the save changes
 * (`PptxSource.firstCharts`). */
export function chartBooks(
  opened: OpenedPptx,
  base?: PptxBase,
  cachedCharts?: Set<string>,
  firsts = new Map<string, ChartBook>(),
): ChartBooks {
  type Known = HeldBook & { id?: string }
  const byId = new Map<string, Known>()
  const byMark = new Map<unknown, Known[]>()
  const first = (el: ChartElement, now: ChartBook, from?: string) => {
    const book = firsts.get(el.id) ?? firsts.get(from ?? '') ?? now
    firsts.set(el.id, book)
    return book
  }
  /** a chart that went in an earlier save, after its data had changed */
  const gone = (el: ChartElement): Known | undefined => {
    const book = firsts.get(el.id)
    return book?.rel && { book, data: '' }
  }
  for (const framed of base ? framesIn(opened, base) : []) {
    const book = heldBook(opened, framed)
    if (!book) continue
    const held = { ...book, id: framed.el.id }
    if (held.book.rel) cachedCharts?.delete(framed.el.id)
    else cachedCharts?.add(framed.el.id)
    byId.set(framed.el.id, held)
    const mark = chartMark(framed.el)
    byMark.set(mark, [...(byMark.get(mark) ?? []), held])
  }
  const put = (el: ChartElement, chart: string) => {
    const data = dataOf(el)
    const mark = chartMark(el)
    // a copy the file has not got yet starts from the one it equals: another may have been edited
    const alike = mark === undefined ? [] : (byMark.get(mark) ?? [])
    const held: Known | undefined =
      byId.get(el.id) ??
      gone(el) ??
      alike.find((h) => h.data === data) ??
      alike[0] ??
      broughtBook(el)
    // Undo can bring back a chart after its slide and part have left the package.
    if (!held && cachedCharts?.has(el.id)) {
      const made = chartBook(opened.archive, chart)
      removeRelationshipAndCollectOwnedTarget(opened.archive, chart, made.rel!.id)
      const xml = made.xml.replace(/<c:externalData\b[^>]*>[\s\S]*?<\/c:externalData>/, '')
      opened.archive.entries.set(chart, new TextEncoder().encode(xml))
      return { kept: true }
    }
    if (!held) return noChartBooks(el, chart)
    const sameData = held.data === data
    const from = sameData ? held.book : first(el, held.book, held.id)
    return {
      kept: putChartBook(opened, chart, held.book, sameData, false, from),
      descr: held.descr,
    }
  }
  return Object.assign(put, {
    first: (el: ChartElement, part: string) => first(el, chartBook(opened.archive, part)),
  })
}
