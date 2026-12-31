// SPDX-License-Identifier: Apache-2.0
// Which chart of the file a chart element is, and that chart's workbook, wherever the element
// is written (docs/spec/pptx-mapping.md, Chart workbooks).
import type { CanvasElement, ChartElement } from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import {
  chartBook,
  chartPartOf,
  cNvPrIdsInXml,
  firstChartBook,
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
export function* framesIn(
  opened: OpenedPptx,
  base: Pick<PptxBase, 'snapshot' | 'source'>,
): Generator<Framed> {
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

/** Call before the save changes anything; what it returns, once the charts of `saved` are written:
 * a chart whose data changed starts from the workbook it had before the first such save. */
export function keepFirstBooks(opened: OpenedPptx, base: PptxBase) {
  const read = (of: Pick<PptxBase, 'snapshot' | 'source'>) =>
    [...framesIn(opened, of)].flatMap((framed) => {
      const held = heldBook(opened, framed)
      return held?.book.path ? [{ ...held, id: framed.el.id, mark: chartMark(framed.el) }] : []
    })
  const before = read(base)
  return (saved: Pick<PptxBase, 'snapshot' | 'source'>) => {
    const first = new Map(base.source.firstBooks)
    for (const { id, mark, book, data } of read(saved)) {
      const was = before.find((b) => b.id === id)
      if (was?.data === data) continue
      // a copy that is new in the file comes from the chart with its mark
      const from = was ?? (mark === undefined ? undefined : before.find((b) => b.mark === mark))
      const own = first.get(id) ?? (from && (first.get(from.id) ?? from.book))
      if (!own) continue
      first.set(id, own)
      const bytes = firstChartBook(own, book)
      if (bytes) opened.archive.entries.set(book.path!, bytes)
    }
    if (first.size) saved.source.firstBooks = first
  }
}

/** The workbooks of the charts in `base`, read before the save changes anything in `opened`, and
 * those that charts brought from another deck */
export function chartBooks(
  opened: OpenedPptx,
  base?: PptxBase,
  cachedCharts?: Set<string>,
): ChartBooks {
  const byId = new Map<string, HeldBook>()
  const byMark = new Map<unknown, HeldBook[]>()
  for (const framed of base ? framesIn(opened, base) : []) {
    const held = heldBook(opened, framed)
    if (!held) continue
    if (held.book.rel) cachedCharts?.delete(framed.el.id)
    else cachedCharts?.add(framed.el.id)
    byId.set(framed.el.id, held)
    const mark = chartMark(framed.el)
    byMark.set(mark, [...(byMark.get(mark) ?? []), held])
  }
  return (el, chart) => {
    const data = dataOf(el)
    const mark = chartMark(el)
    // a copy the file has not got yet starts from the one it equals: another may have been edited
    const alike = mark === undefined ? [] : (byMark.get(mark) ?? [])
    const held =
      byId.get(el.id) ?? alike.find((h) => h.data === data) ?? alike[0] ?? broughtBook(el)
    // Undo can bring back a chart after its slide and part have left the package.
    if (!held && cachedCharts?.has(el.id)) {
      const made = chartBook(opened.archive, chart)
      removeRelationshipAndCollectOwnedTarget(opened.archive, chart, made.rel!.id)
      const xml = made.xml.replace(/<c:externalData\b[^>]*>[\s\S]*?<\/c:externalData>/, '')
      opened.archive.entries.set(chart, new TextEncoder().encode(xml))
      return { kept: true }
    }
    return held
      ? { kept: putChartBook(opened, chart, held.book, held.data === data), descr: held.descr }
      : noChartBooks(el, chart)
  }
}
