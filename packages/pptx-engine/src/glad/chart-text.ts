// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import { chartexTitle } from '../chartex-build'
import type { ChartModel } from '../chart'
import * as engine from '../index'
import type { ChartElement, Slide, SlideElement } from '../types'
import { escapeXmlAttr } from '../xml-utils'
import { resolveTarget } from '../zip'
import { chartBook, chartPartOf, putChartBook, type ChartBook } from './chart-book'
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

/**
 * The scheme as each slice's own colour, by series and point: PowerPoint paints a whole pie in
 * its series' colour. Undefined for other charts, whose series take the scheme. `switched`: the
 * engine turns series and points round afterwards, so each series here is a slice there.
 */
function sliceColors<C>(
  kind: string,
  scheme: C[] | undefined,
  categories: string[],
  n: number,
  switched = false,
) {
  if (!scheme?.length || !/^(?:pie|doughnut)/.test(kind)) return undefined
  return Array.from({ length: n }, (_s, row) =>
    categories.map((_c, i) => scheme[(switched ? row : i) % scheme.length]),
  )
}

export function addChart(
  opened: engine.OpenedPptx,
  slideIndex: number,
  { defaultTextPt, defaultTextColor, fontFamily, ...opts }: NewChartOptions,
): ReturnType<typeof engine.addChart> {
  const { kind, colorScheme, categories, series } = opts
  const pointColors = opts.pointColors ?? sliceColors(kind, colorScheme, categories, series.length)
  const added = engine.addChart(opened, slideIndex, { ...opts, pointColors })
  const el = added && chartsOf(added.slide.elements).find((c) => c.id === added.elementId)
  if (!el) return added
  const text = { defaultTextPt, defaultTextColor, fontFamily }
  writeChartText(opened, added!.slide, el, el.anchor.originalXml, text)
  return added
}

/**
 * New names, values and category names in the chart part `chart`, all else of which stays, as does
 * its workbook where the data can go into it (`false`: it has a new one). Undefined, with nothing
 * written, when they have no sure place: as with another number of series or categories. `first`:
 * the chart as it was before earlier saves (`putChartBook`).
 */
export function setChartData(
  opened: engine.OpenedPptx,
  chart: string,
  { categories, series }: Pick<engine.NewChartOptions, 'categories' | 'series'>,
  first?: ChartBook,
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
  return putChartBook(opened, chart, book, false, true, first)
}
const BLANK = '\uE000'
const BLANK_POINT = new RegExp(`<c:pt idx="\\d+"><c:v>${BLANK}</c:v></c:pt>`, 'g')

type EditChart = Parameters<typeof engine.editChartElement>

// PowerPoint repairs a file whose axis has its parts in another order
const AXIS_ORDER = [
  'catScaling',
  'valScaling',
  'title',
  'units',
  'majorGridlines',
  'minorGridlines',
]
const axisPart = (tags: string) => new RegExp(`<cx:(${tags})\\b[^>]*?(?:/>|>[\\s\\S]*?</cx:\\1>)`)

function chartExLook(xml: string, patch: EditChart[3]) {
  const { title, legendPos, dataLabels, gapWidthPct } = patch
  const put = (part: string, tag: string, value: string, before: string) => {
    const element = new RegExp(`<cx:${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</cx:${tag}>)`)
    return element.test(part)
      ? part.replace(element, () => value)
      : part.replace(before, () => value + before)
  }
  if (title !== undefined)
    xml = xml.replace(/<cx:chart\b[\s\S]*?<cx:plotArea/, (part) =>
      put(part, 'title', chartexTitle(title), '<cx:plotArea'),
    )
  if (legendPos !== undefined) {
    const legend =
      legendPos === 'none' ? '' : `<cx:legend pos="${legendPos}" align="ctr" overlay="0"/>`
    xml = put(xml, 'legend', legend, '</cx:chart>')
  }
  if (dataLabels !== undefined) {
    const labels = dataLabels ? '<cx:dataLabels><cx:visibility value="1"/></cx:dataLabels>' : ''
    xml = xml.replace(/<cx:series\b[^>]*>[\s\S]*?<\/cx:series>/g, (ser) =>
      put(ser, 'dataLabels', labels, '<cx:dataId'),
    )
  }
  if (gapWidthPct !== undefined)
    xml = xml.replace(
      /(<cx:catScaling\b[^>]*gapWidth=")[^"]*/,
      (_, head) => head + gapWidthPct / 100,
    )
  return xml.replace(/<cx:axis\b[^>]*>[\s\S]*?<\/cx:axis>/g, (axis) => {
    const cat = axis.includes('<cx:catScaling')
    const major = cat ? patch.catGridlines : patch.gridlines
    const minor = cat ? patch.catMinorGridlines : patch.minorGridlines
    const name = cat ? patch.catAxisTitle : patch.valAxisTitle
    const set = (tag: string, value: string) => {
      axis = axis.replace(axisPart(tag), '')
      const before = AXIS_ORDER.slice(0, AXIS_ORDER.indexOf(tag)).join('|')
      const head = new RegExp(`^<cx:axis\\b[^>]*>(?:${axisPart(before).source})*`)
      axis = axis.replace(head, (start) => start + value)
    }
    if (name !== undefined) set('title', chartexTitle(name))
    if (major !== undefined) set('majorGridlines', major ? '<cx:majorGridlines/>' : '')
    if (minor !== undefined) set('minorGridlines', minor ? '<cx:minorGridlines/>' : '')
    return axis
  })
}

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
  const kind = patch.kind ?? el.chart.kind
  const { colorScheme, switchRowCol } = patch
  const slices = sliceColors(kind, colorScheme, categories, series.length, switchRowCol)
  if (slices)
    patch.pointColors = Object.fromEntries(
      slices.map((row, i) => [i, { ...row, ...patch.pointColors?.[i] }]),
    )
  const named = series.map((s) => ({ name: s.name ?? '', values: s.values }))
  if (was && dataOnly && setChartData(opened, was, { categories, series: named }) !== undefined) {
    writeChartText(opened, slide!, el, frameXml(slide!, el, groupId), {})
    return true
  }
  const book = was && chartBook(archive, was)
  const sameData = !patch.categories && !patch.series && !patch.switchRowCol
  const extended = engine.isChartexKind(el.chart.kind)
  const keepPart = extended && (!patch.kind || patch.kind === el.chart.kind)
  const rebuild = !keepPart || !sameData
  if (rebuild && !engine.editChartElement(opened, slideIndex, elementId, patch, groupId))
    return false
  const frame = frameXml(slide!, el, groupId)
  const now = chartPartOf(archive, slide!.path, frame)
  if (book && now && rebuild) {
    const keepLook =
      keepPart &&
      !patch.switchRowCol &&
      series.length === el.chart.series.length &&
      !!categories.length === !!el.chart.categories.length
    putChartBook(opened, now, book, sameData, keepLook)
  }
  if (now && extended) {
    let xml = archive.readText(now)!
    const totals = el.chart.waterfall?.subtotals
    if (totals && keepPart && rebuild) {
      const count = categories.length || series[0]!.values.length
      const points = totals.filter((i) => i < count).map((i) => `<cx:idx val="${i}"/>`)
      xml = xml.replace(
        /<cx:subtotals(?:\/>|>[\s\S]*?<\/cx:subtotals>)/,
        () => `<cx:subtotals>${points.join('')}</cx:subtotals>`,
      )
    }
    archive.entries.set(now, Buffer.from(chartExLook(xml, patch)))
  }
  writeChartText(opened, slide!, el, frame, text)
  return true
}
