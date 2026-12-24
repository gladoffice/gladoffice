// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import type { ChartModel } from '../chart'
import * as engine from '../index'
import type { Slide, SlideElement } from '../types'
import { escapeXmlAttr } from '../xml-utils'
import { resolveTarget } from '../zip'
import { holdChartWorkbooks } from './chart-book'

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

const elementById = (elements: SlideElement[], id: string): SlideElement | undefined => {
  for (const el of elements) {
    const found = el.id === id ? el : el.type === 'group' && elementById(el.children, id)
    if (found) return found
  }
  return undefined
}

/** The XML of a chart's frame, on the slide or in the top-level group `groupId` */
function frameXml(slide: Slide, el: SlideElement, groupId?: string): string {
  const member = groupId ? engine.findGroupMember(slide, groupId, el.id) : null
  return (member && engine.groupMemberXml(member.grp, member.chain)) ?? el.anchor.originalXml
}

/** The text goes into the part and into the model, which the engine read before it was there */
function writeChartText(
  { archive }: engine.OpenedPptx,
  slide: Slide,
  frame: string,
  model: ChartModel,
  text: ChartText,
): void {
  const rid = /<c:chart\b[^>]*\br:id=["']([^"']+)/.exec(frame)?.[1]
  const rel = rid && archive.readRels(slide.path).get(rid)
  const path = rel && resolveTarget(slide.path, rel.target)
  const xml = path && archive.readText(path)
  if (!xml) return
  archive.entries.set(path, Buffer.from(withChartText(xml, text), 'utf8'))
  for (const [key, value] of Object.entries(text)) if (value) Object.assign(model, { [key]: value })
}

export const buildChartSpaceXml = (opts: NewChartOptions): string =>
  withChartText(engine.buildChartSpaceXml(opts), opts)

export function addChart(
  opened: engine.OpenedPptx,
  slideIndex: number,
  { defaultTextPt, defaultTextColor, fontFamily, ...opts }: NewChartOptions,
): ReturnType<typeof engine.addChart> {
  const added = engine.addChart(opened, slideIndex, opts)
  const el = added && elementById(added.slide.elements, added.elementId)
  if (el?.type !== 'chart') return added
  const text = { defaultTextPt, defaultTextColor, fontFamily }
  writeChartText(opened, added!.slide, el.anchor.originalXml, el.chart, text)
  return added
}

type EditChart = Parameters<typeof engine.editChartElement>

export function editChartElement(
  opened: engine.OpenedPptx,
  slideIndex: number,
  elementId: string,
  { defaultTextPt, defaultTextColor, fontFamily, ...patch }: EditChart[3] & ChartText,
  groupId?: string,
): boolean {
  const slide = opened.deck.slides[slideIndex]
  const el = slide && elementById(slide.elements, elementId)
  if (el?.type !== 'chart') return false
  const text = chartTextOf({ defaultTextPt, defaultTextColor, fontFamily }, el.chart)
  const putWorkbookBack = holdChartWorkbooks(opened, slide!.path, frameXml(slide!, el, groupId))
  if (!engine.editChartElement(opened, slideIndex, elementId, patch, groupId)) return false
  const frame = frameXml(slide!, el, groupId)
  putWorkbookBack(frame, !patch.categories && !patch.series && !patch.switchRowCol)
  writeChartText(opened, slide!, frame, el.chart, text)
  return true
}
