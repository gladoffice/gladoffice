// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import type { ChartModel } from '../chart'
import * as engine from '../index'
import type { ChartElement, Slide, SlideElement } from '../types'
import { escapeXmlAttr } from '../xml-utils'
import { resolveTarget } from '../zip'
import { chartBook, chartPartOf, putChartBook } from './chart-book'
import { isExtended, seriesXml } from './chart-ranges'

/** Chart text (chart space c:txPr); what is unset is PowerPoint's 10 pt or the theme's */
export interface ChartText {
  defaultTextPt?: number
  /** #RRGGBB */
  defaultTextColor?: string
  /** the latin, East Asian and complex script typeface */
  fontFamily?: string
}

export type NewChartOptions = engine.NewChartOptions & ChartText

/** The text of an edited chart: a rebuild keeps what the edit does not set */
const chartTextOf = (patch: ChartText, existing: ChartModel): ChartText => ({
  defaultTextPt: patch.defaultTextPt ?? existing.defaultTextPt,
  defaultTextColor: patch.defaultTextColor ?? existing.defaultTextColor,
  fontFamily: patch.fontFamily ?? existing.fontFamily,
})

/** A chart part with its c:txPr, which stands after c:chart and c:spPr */
function withChartText(xml: string, text: ChartText): string {
  const pt = text.defaultTextPt
  const color = text.defaultTextColor?.replace('#', '').slice(0, 6).toUpperCase()
  const font = text.fontFamily ? escapeXmlAttr(text.fontFamily) : ''
  if (!pt && !color && !font) return xml
  const size = pt ? ` sz="${Math.round(pt * 100)}"` : ''
  const fill = color ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` : ''
  const faces = font
    ? `<a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface="${font}"/>`
    : ''
  const txPr =
    '<c:txPr><a:bodyPr/><a:lstStyle/>' +
    `<a:p><a:pPr><a:defRPr${size}>${fill}${faces}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p>` +
    '</c:txPr>'
  return xml.replace(
    /(<\/c:chart>(?:<c:spPr>[\s\S]*?<\/c:spPr>)?)(?:<c:txPr>[\s\S]*?<\/c:txPr>)?/,
    (_all, before: string) => before + txPr,
  )
}

const chartsOf = (elements: SlideElement[]): ChartElement[] =>
  elements.flatMap((el) =>
    el.type === 'chart' ? [el] : el.type === 'group' ? chartsOf(el.children) : [],
  )

/** The XML of a chart's frame, on the slide or in the top-level group `groupId` */
function frameXml(slide: Slide, el: SlideElement, groupId?: string): string {
  const member = groupId ? engine.findGroupMember(slide, groupId, el.id) : null
  return (member && engine.groupMemberXml(member.grp, member.chain)) ?? el.anchor.originalXml
}

/** The text goes into the part, and the model becomes what the part says: the next edit starts there */
function writeChartText(
  { archive }: engine.OpenedPptx,
  slide: Slide,
  el: ChartElement,
  frame: string,
  text: ChartText,
): void {
  const path = chartPartOf(archive, slide.path, frame)
  const xml = path && archive.readText(path)
  if (!xml) return
  archive.entries.set(path, Buffer.from(withChartText(xml, text), 'utf8'))
  const charts = chartsOf(slide.elements)
  archive.entries.set(slide.path, Buffer.from(engine.patchSlideXml(slide), 'utf8'))
  const read = chartsOf(engine.parseSlideFromArchive(archive, slide.path)?.elements ?? [])
  if (read.length === charts.length) el.chart = read[charts.indexOf(el)]!.chart
}

export const buildChartSpaceXml = (opts: NewChartOptions): string =>
  withChartText(engine.buildChartSpaceXml(opts), opts)

export function addChart(
  opened: engine.OpenedPptx,
  slideIndex: number,
  { defaultTextPt, defaultTextColor, fontFamily, ...opts }: NewChartOptions,
): ReturnType<typeof engine.addChart> {
  const added = engine.addChart(opened, slideIndex, opts)
  const el = added && chartsOf(added.slide.elements).find((c) => c.id === added.elementId)
  if (!el) return added
  const text = { defaultTextPt, defaultTextColor, fontFamily }
  writeChartText(opened, added!.slide, el, el.anchor.originalXml, text)
  return added
}

/**
 * New names, values and category names in the chart part `chart`, all else of which stays, as does
 * its workbook where the data can go into it (`false`: it has a new one). Undefined, with nothing
 * written, when they have no sure place: as with another number of series or categories.
 */
export function setChartData(
  opened: engine.OpenedPptx,
  chart: string,
  { categories, series }: Pick<engine.NewChartOptions, 'categories' | 'series'>,
): boolean | undefined {
  const { archive, deck } = opened
  const uses = deck.slides.flatMap((slide) =>
    [...archive.readRels(slide.path).values()]
      .filter((r) => r.targetMode !== 'External' && resolveTarget(slide.path, r.target) === chart)
      .flatMap((r) => engine.patchSlideXml(slide).split(`r:id="${r.id}"`).slice(1)),
  )
  const book = chartBook(archive, chart)
  const own = seriesXml(book.xml)
  const count = (xml = '') => Number(/<c:ptCount val="(\d+)"/.exec(xml)?.[1])
  if (
    uses.length !== 1 ||
    !(book.bytes || book.rel?.targetMode === 'External') ||
    isExtended(book.xml) ||
    /<c:(?:bubbleSize|multiLvlStrRef)>|<c:xVal>\s*<c:strRef>/.test(book.xml) ||
    own.length !== series.length ||
    own.some(
      (ser, i) =>
        (ser.name === undefined && series[i]!.name) || count(ser.categories) !== categories.length,
    )
  )
    return undefined
  const kind = book.xml.includes('<c:xVal>') ? 'scatter' : 'bar'
  const data = { kind, categories, series, offset: { x: 0, y: 0, cx: 0, cy: 0 } } as const
  const rel = engine.writeChartWorkbook(opened, chart, data)
  // the writer leaves out a name or categories that are all blank, and with them the cells they
  // are in: a mark stands for each blank until it has written them
  const marked = {
    ...data,
    categories: categories.map((c) => c || BLANK),
    series: series.map((s) => ({ ...s, name: s.name || BLANK })),
  }
  const xml = engine.buildChartSpaceXml(marked, rel).replace(BLANK_POINT, '')
  archive.entries.set(chart, Buffer.from(xml, 'utf8'))
  return putChartBook(opened, chart, book, false, true)
}
const BLANK = '\uE000'
const BLANK_POINT = new RegExp(`<c:pt idx="\\d+"><c:v>${BLANK}</c:v></c:pt>`, 'g')

type EditChart = Parameters<typeof engine.editChartElement>

export function editChartElement(
  opened: engine.OpenedPptx,
  slideIndex: number,
  elementId: string,
  { defaultTextPt, defaultTextColor, fontFamily, ...patch }: EditChart[3] & ChartText,
  groupId?: string,
): boolean {
  const slide = opened.deck.slides[slideIndex]
  const el = slide && chartsOf(slide.elements).find((c) => c.id === elementId)
  if (!el) return false
  const text = chartTextOf({ defaultTextPt, defaultTextColor, fontFamily }, el.chart)
  const { archive } = opened
  const was = chartPartOf(archive, slide!.path, frameXml(slide!, el, groupId))
  const { categories = el.chart.categories, series = el.chart.series, ...look } = patch
  const dataOnly =
    // a scatter chart's x values are not among its categories
    (el.chart.kind !== 'scatter' || !!patch.categories) &&
    Object.values({ ...look, defaultTextPt, defaultTextColor, fontFamily }).every(
      (v) => v === undefined,
    )
  const named = series.map((s) => ({ name: s.name ?? '', values: s.values as number[] }))
  if (was && dataOnly && setChartData(opened, was, { categories, series: named }) !== undefined) {
    writeChartText(opened, slide!, el, frameXml(slide!, el, groupId), {})
    return true
  }
  const book = was && chartBook(archive, was)
  if (!engine.editChartElement(opened, slideIndex, elementId, patch, groupId)) return false
  const frame = frameXml(slide!, el, groupId)
  const now = chartPartOf(archive, slide!.path, frame)
  if (book && now)
    putChartBook(opened, now, book, !patch.categories && !patch.series && !patch.switchRowCol)
  writeChartText(opened, slide!, el, frame, text)
  return true
}
