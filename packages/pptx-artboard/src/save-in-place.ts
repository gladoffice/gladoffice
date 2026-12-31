// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: a changed element keeps its own XML, and only what changed is written
// into it (docs/spec/pptx-mapping.md, A changed shape keeps its own XML).
import {
  cellBoxes,
  cellText,
  connectorBox,
  linkHref,
  marksAsRuns,
  presetFor,
  hasTextRect,
  textInShape,
  textParagraphs,
  type CanvasElement,
  type ChartElement,
  type ElementLink,
  type GroupElement,
  type ImageElement,
  type ShapeElement,
  type TableElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  child,
  children,
  insertChild,
  make,
  parse,
  removeAttr,
  removeEl,
  serialize,
  setAttr,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import {
  chartPartOf,
  cleanupSupersededSlideResources,
  ensureRunLinkRels,
  escapeXmlAttr,
  generateParagraphXml,
  labelAlt,
  patchedElementXml,
  patchPictureSrcRect,
  patchSlideXml,
  setChartData,
  type OpenedPptx,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { altOf } from './alt-text'
import { carry, carryAttrs, insertedFirst, parseIn, put } from './carry'
import { carryText, type LinkXml } from './carry-text'
import { writtenData, type ChartBooks } from './chart'
import { coverRect, type ExportNotice, type LoadImage } from './export-paint'
import { connectorFrame, line, pictureCrop, pictureGeometryXml, shape } from './export-shapes'
import { engineRunLink, text } from './export-text'
import { readsBack } from './read-back'
import { fitsText, same, turnedDiagram, unlabelled } from './save-compare'
import { tableXml } from './table'
import { emu } from './units'

/** The slide an element is on, and what writing on it takes. */
interface OnSlide {
  opened: OpenedPptx
  index: number
  load: LoadImage
  /** the document's page ids in order, for links to a page */
  pages: string[]
  notice: ExportNotice[]
  books: ChartBooks
}
/** With what was written on the slide only to compare, which names the pictures and links it added. */
type Writing = OnSlide & { made: string[] }

/** Takes the pictures and links the XML `gone` names off the slide, but what the slide or `kept`
 * still names. */
export function tidy(opened: OpenedPptx, index: number, gone: string, kept = ''): void {
  const slide = opened.deck.slides[index]!
  if (/\sr:\w+=/.test(gone))
    cleanupSupersededSlideResources(opened, slide, gone, patchSlideXml(slide) + kept)
}

const place = ({ x, y, width, height, rotation }: CanvasElement) => ({
  ...{ x, y, width, height },
  rotation,
})

/** The boxes (px), turns and flips of an element now and as it was, as its shape's `a:xfrm` says
 * them; the shape's own moves by the change. `size`: the shape's on the slide. */
export function boxesOf(
  live: SlideElement,
  el: CanvasElement,
  was: CanvasElement,
  size = live.transform.offset,
) {
  const { rot, flipH, flipV } = live.transform
  const turned = rot || (!el.rotation && !was.rotation) ? size : undefined
  const [now, old] = [boxOf(el, turned), boxOf(was, turned)]
  // an upright or level line is not seen to be flipped across itself, but the file may say so;
  // it runs from its start as its other flip says
  if (el.type === 'line' && !turned) {
    const flat = (b: typeof old, side: 'width' | 'height') => b[side] < 0.01
    if (flat(old, 'width')) {
      old.flipH = flipH !== (flipV !== old.flipV)
      if (flat(now, 'width')) now.flipH = old.flipH
    } else if (flat(old, 'height')) {
      old.flipV = flipV !== (flipH !== old.flipH)
      if (flat(now, 'height')) now.flipV = old.flipV
    }
  }
  return [now, old] as const
}

/** A plain line's box goes from end to end; of one whose box is `turned`, the line is the diagonal. */
function boxOf(el: CanvasElement, turned?: { cx: number; cy: number }) {
  if (el.type === 'line' && el.connector) return connectorFrame(el)
  const flips = { flipH: 'flipH' in el && !!el.flipH, flipV: 'flipV' in el && !!el.flipV }
  if (el.type !== 'line') return { ...place(el), ...flips }
  const [cx, cy, half] = [el.x + el.width / 2, el.y + el.height / 2, el.width / 2]
  if (turned) {
    const slope = Math.atan2(turned.cy, turned.cx)
    const [width, height] = [el.width * Math.cos(slope), el.width * Math.sin(slope)]
    return { ...place(el), x: cx - width / 2, y: cy - height / 2, width, height, ...flips }
  }
  const angle = (el.rotation * Math.PI) / 180
  const [dx, dy] = [half * Math.cos(angle), half * Math.sin(angle)]
  return { ...connectorBox({ x: cx - dx, y: cy - dy }, { x: cx + dx, y: cy + dy }), rotation: 0 }
}

/** the element as the export writes it, on an empty copy of the slide and without its text; null
 * for a drawn line or fill, which is several shapes, or when a picture does not load */
async function written(on: Writing, el: CanvasElement): Promise<El | null> {
  const { opened, index } = on
  const slide = { ...opened.deck.slides[index]!, elements: [] as SlideElement[] }
  const slides = opened.deck.slides.map((s, i) => (i === index ? slide : s))
  const empty = { ...opened, deck: { ...opened.deck, slides } }
  if ('strokeKind' in el && el.strokeKind) return null
  if (el.type === 'text')
    text(empty, index, { ...el, text: '', paragraphs: undefined, field: undefined }, [])
  else if (el.type === 'line') line(empty, index, slide, el)
  else if (el.type !== 'shape' || el.fillSketch || !(await shape(empty, slide, el, on.load)))
    return null
  const xmls = slide.elements.map(patchedElementXml)
  on.made.push(...xmls)
  return xmls.length === 1 ? parse(xmls[0]!)!.root : null
}

/** `a:hlinkClick` for a link, with one relationship for it on the slide */
function linkWriter({ opened, index, pages, made }: Writing): LinkXml {
  const links = new Map<string, string | undefined>()
  return (href) => {
    if (!links.has(href)) {
      const runs = [{ text: '-', hyperlink: engineRunLink(href, pages) }]
      ensureRunLinkRels(opened, index, [{ runs }])
      const xml = generateParagraphXml({ runs } as never)
      made.push(xml)
      links.set(href, /<a:hlinkClick\b[^>]*>/.exec(xml)?.[0])
    }
    return links.get(href)
  }
}

/** Writes a shape's name, alternative text and link on its label. */
function relabel(label: El, el: CanvasElement, was: CanvasElement, link: LinkXml): void {
  if (!same(el.name, was.name)) setAttr(label, 'name', escapeXmlAttr(el.name ?? ''))
  if (altOf(el) !== altOf(was)) labelAlt(label, altOf(el))
  const have = child(label, 'a:hlinkClick')
  if (same(el.link, was.link) || (!have && onWords(el, was))) return
  relink(have ?? insertedFirst(label, '<a:hlinkClick/>'), el, link)
}

/** Gives a click the link of `el`. One that also plays a sound keeps it. */
function relink(have: El, el: CanvasElement, link: LinkXml): void {
  const markup = el.link && link(linkHref(el.link as ElementLink))
  if (!markup && !children(have).length) return removeEl(have)
  for (const name of ['r:id', 'action']) removeAttr(have, name)
  carryAttrs(have, undefined, parse(markup ?? NO_LINK)!.root)
}
const NO_LINK = '<a:hlinkClick r:id="" action="ppaction://noaction"/>'

/** The XML of a group in a group with its new name, alternative text and link. */
export function relabelled(
  on: OnSlide,
  xml: string,
  el: CanvasElement,
  was: CanvasElement,
): string {
  const made: string[] = []
  const root = parseIn(on.opened.deck.slides[on.index]!.bodyPrefix, xml)
  const label = root && children(root).flatMap((k) => children(k, 'p:cNvPr'))[0]
  if (!label) return xml
  relabel(label, el, was, linkWriter({ ...on, made }))
  const now = serialize(root)
  tidy(on.opened, on.index, made.join(''), now)
  return now
}

/** Whether the link of a text may stand on its words, all of which share it: as the box's own link
 * it is not on its runs. */
const onWords = (el: CanvasElement, was: CanvasElement): boolean =>
  el.type === 'text' &&
  !!was.link &&
  !textParagraphs(was as TextElement).some((p) => p.runs.some((r) => r.href))

/** The elements that are one shape: itself, or a shape and its text in a group, whose opacity is
 * multiplied into both, as in Export. */
const partsOf = (el: CanvasElement): CanvasElement[] =>
  (el.type === 'group'
    ? el.children.map((c) => ({ ...c, opacity: c.opacity * el.opacity }) as CanvasElement)
    : [el]
  ).map((p) => (p.type === 'text' ? marksAsRuns(p) : p))

/** Whether a shape draws something: a placeholder with neither fill nor outline opens as its text
 * alone, which has the shape's whole box. */
const seen = (s: ShapeElement) =>
  (!!s.stroke && s.strokeWidth > 0) ||
  !!s.fillImage ||
  !!s.fillPattern ||
  !/^(none|transparent)$/.test(String(s.fill))

/** whether a shape and its text still are where the box of both puts them */
function sameLayout(el: CanvasElement, was: CanvasElement, placeholder: boolean): boolean {
  if (el.type !== 'group' || was.type !== 'group') return true
  const [sx, sy] = [el.width / was.width, el.height / was.height]
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5
  const turns = (g: GroupElement) =>
    (g.children as ShapeElement[]).map((c) => [c.id, c.rotation, !!c.flipH, !!c.flipV])
  const own = (g: GroupElement) => ({ ...unlabelled(g), children: turns(g), opacity: 1 })
  if (!same(own(el), own(was))) return false
  // a text in its shape's text rectangle is one there again: opened, it lies nowhere else
  const [now, old] = [el, was].map((g) => g.children[0] as ShapeElement)
  const ruled = textInShape(was) && (hasTextRect(now!) || hasTextRect(old!))
  if (ruled && !(textInShape(el) && (!placeholder || seen(now!)))) return false
  return el.children.every((c, i) => {
    if (ruled && i === 1) return true
    const o = was.children[i]!
    const at = near(c.x, o.x * sx) && near(c.y, o.y * sy) && near(c.width, o.width * sx)
    return at && (fitsText(c) || near(c.height, o.height * sy))
  })
}

/** whether a connector still turns the way it did, or is of the kinds the model draws, whose
 * bends any turn and flip of the box can say */
function sameWay(own: El, el: CanvasElement, was: CanvasElement): boolean {
  const drawn = /prst="(?:line|straightConnector1|(?:bent|curved)Connector3)"/
  if (own.name !== 'p:cxnSp' || drawn.test(serialize(own))) return true
  const way = (e: CanvasElement) => ({ ...boxOf(e), x: 0, y: 0, width: 0, height: 0 })
  return same(way(el), way(was))
}

const table = (root: El) => walk(root).find((el) => el.name === 'a:tbl')!

/** A table's new cells' looks, texts, column widths and row heights; false when it has other
 * rows, columns or merged cells. */
function keepTable(on: Writing, frame: El, el: TableElement, was: TableElement): boolean {
  const spans = (t: TableElement) => [
    t.columns.length,
    t.rows.map((r) => r.cells.map((c) => [c.colSpan, c.rowSpan, c.merged])),
  ]
  if (!same(spans(el), spans(was))) return false
  const xmls = [serialize(frame), tableXml(was, 1, () => []), tableXml(el, 1, () => [])] as const
  const [own, before, after] = [frame, ...xmls.slice(1).map((xml) => parse(xml)!.root)].map(table)
  const link = linkWriter(on)
  /** each `name` element of the three tables */
  const each = (name: string, write: (own: El, before: El, after: El, i: number) => boolean) => {
    const [a, b, c] = [own, before, after].map((t) => walk(t!).filter((k) => k.name === name))
    return a!.length === b!.length && a!.every((k, i) => write(k, b![i]!, c![i]!, i))
  }
  /** the text of each cell that is not merged into another, by its place in the table */
  const texts = (t: TableElement) =>
    new Map(cellBoxes(t).map((b) => [b.row * t.columns.length + b.col, cellText(t, b)]))
  const [now, old] = [texts(el), texts(was)]
  const attrs = (a: El, b: El, c: El) => (carryAttrs(a, b, c), true)
  const props = (name: string, a: El, b: El, c: El) =>
    carry(child(a, name) ?? put(a, `<${name}/>`), child(b, name), child(c, name))
  props('a:tblPr', own!, before!, after!)
  return (
    each('a:gridCol', attrs) &&
    each('a:tr', attrs) &&
    each('a:tc', (cell, b, c, i) => {
      if (serialize(b) !== serialize(c)) props('a:tcPr', cell, b, c)
      const text = now.get(i)
      const body = child(cell, 'a:txBody')
      return !text || (!!body && carryText(body, text, old.get(i)!, link))
    }) &&
    readsBack(on, serialize(frame), ...xmls)
  )
}

/** A chart's new names and values, in its own part and workbook; false when its look or how many
 * series or categories it has changed too. */
function keepChart(on: Writing, frame: El, el: ChartElement, was: ChartElement): boolean {
  const { archive, deck } = on.opened
  const look = (c: ChartElement) => {
    const series = c.chart.series.map((s) => ({ ...s, name: '', values: s.values.length }))
    return {
      ...unlabelled(c),
      chart: { ...c.chart, series, categories: c.chart.categories.length },
    }
  }
  const part = chartPartOf(archive, deck.slides[on.index]!.path, serialize(frame))
  if (!part || !same(look(el), look(was))) return false
  const kept = setChartData(on.opened, part, writtenData(el.chart), on.books.first?.(el, part))
  if (kept === false)
    on.notice.push({ page: on.index, kind: 'workbook', element: el.name ?? el.id })
  return kept !== undefined
}

/** Writes what changed of one part of a shape, its body or its text. */
async function keepPart(
  on: Writing,
  own: El,
  el: CanvasElement,
  was: CanvasElement,
  link: LinkXml,
): Promise<boolean> {
  const resized = !same([el.width, el.height], [was.width, was.height])
  // the box moves on its own: at one size, only what else changed differs. A shape of ours that
  // PowerPoint has not (a pill) is another outline at a new size
  const outline = resized && el.type === 'shape' && !el.path && !presetFor(el.shapeId, el.adjust)
  let [before, after] = [{ ...was, ...(outline ? {} : place(el)) } as CanvasElement, el]
  // a picture that covers its shape is cut anew for a new size
  let cover: string | undefined
  if (el.type === 'shape' && el.fillImage && same(el.fillImage, (was as ShapeElement).fillImage)) {
    // nor is the colour under it, whose opacity would be carried over the picture
    const bare = { fillImage: undefined, fill: 'transparent' }
    before = { ...before, ...bare } as CanvasElement
    after = { ...el, ...bare }
    if (el.opacity !== was.opacity) fade(own, (1 - (el.fillImage.transparency ?? 0)) * el.opacity)
    if (resized && el.fillImage.mode === 'fill') {
      const bytes = (await on.load(el.fillImage.src))?.bytes
      const rect = (s: CanvasElement) => bytes && coverRect(bytes, s.width, s.height)
      if (rect(el) !== rect(was)) cover = rect(el)
    }
  }
  const fill = child(child(own, 'p:spPr')!, 'a:blipFill')
  if (cover !== undefined && fill) {
    children(fill, 'a:srcRect').forEach(removeEl)
    const after = fill.kids.findIndex((k) => k === child(fill, 'a:blip')) + 1
    if (cover) insertChild(fill, make(fill, cover), after)
  }
  if (!outline && same(unlabelled(before), unlabelled(after))) return true
  const [a, b] = [await written(on, before), await written(on, after)]
  if (!a || !b) return false
  const xmls = [serialize(own), serialize(a), serialize(b)] as const
  carry(child(own, 'p:spPr')!, child(a, 'p:spPr'), child(b, 'p:spPr'))
  if (el.type === 'text') {
    const body = child(own, 'p:txBody')
    if (!body) return false
    const props = (root: El) => child(child(root, 'p:txBody')!, 'a:bodyPr')
    carry(child(body, 'a:bodyPr')!, props(a), props(b))
    if (!carryText(body, el, was as TextElement, link)) return false
  }
  return readsBack(on, serialize(own), ...xmls)
}

/** Gives a picture its opacity, and the outline of its new size: PowerPoint stretches it with the box. */
function reframe(own: El, el: ImageElement, was: ImageElement): void {
  const outline = (e: ImageElement) => {
    const xml = pictureGeometryXml(e, emu(e.width), emu(e.height)) ?? ''
    return parse(`<p:spPr>${xml}</p:spPr>`)!.root
  }
  carry(child(own, 'p:spPr')!, outline(was), outline(el))
  if (el.opacity !== was.opacity) fade(own, el.opacity)
}

/** Gives the picture of a shape its opacity. */
function fade(own: El, opacity: number): void {
  const blip = walk(own).find((k) => k.name === 'a:blip')
  if (!blip) return
  children(blip, 'a:alphaModFix').forEach(removeEl)
  if (opacity < 1) insertedFirst(blip, `<a:alphaModFix amt="${Math.round(opacity * 100000)}"/>`)
}

/** The XML of a picture with the part of it that shows at its new size, which PowerPoint stretches. */
function recut(xml: string, el: ImageElement, was: ImageElement): string {
  // the canvas measures the picture's own proportions when it shows it
  const old = pictureCrop({ ...was, naturalAspect: el.naturalAspect })
  const now = pictureCrop(el)
  return same(old, now) ? xml : patchPictureSrcRect(xml, now)
}

/** Whether a shape's XML holds a PowerPoint equation, which the model has only a picture of
 * unless there are words beside it. */
export const hasEquation = (xml: string): boolean => /<m:oMath\b/.test(xml)

/**
 * The XML of a shape (`xml`) that was `was` when the file was opened, with what `el` has
 * otherwise written into it, but its box (`boxOf`), which is the caller's to move. Null when the
 * change has no sure place in it; the shape is written anew then.
 */
export async function keepXml(
  on: OnSlide,
  xml: string,
  el: CanvasElement,
  was: CanvasElement,
): Promise<string | null> {
  const made: string[] = []
  const kept = await keep({ ...on, made }, xml, el, was)
  tidy(on.opened, on.index, made.join(''), kept ?? '')
  return kept
}

async function keep(
  on: Writing,
  xml: string,
  el: CanvasElement,
  was: CanvasElement,
): Promise<string | null> {
  const root = parseIn(on.opened.deck.slides[on.index]!.bodyPrefix, xml)
  if (!root || el.type !== was.type || turnedDiagram(el, was)) return null
  // the branches of a markup-compatibility block are one shape, and the first is the real one
  const branches =
    root.name === 'mc:AlternateContent' ? children(root).flatMap((b) => children(b)) : [root]
  const own = branches[0]!
  const [now, old] = [partsOf(el), partsOf(was)]
  const link = linkWriter(on)
  // a picture's opacity is written on it below
  const picture = own.name === 'p:pic' && el.type === 'image'
  const before = picture ? { ...was, opacity: el.opacity } : was
  const changed = !same(unlabelled(el), unlabelled(before as CanvasElement))
  const resized = !same([el.width, el.height], [was.width, was.height])
  // of a block that is no equation it is the fallback that shows
  if (branches.length > 1 && changed && !hasEquation(xml)) return null
  if (el.type === 'table' && changed) {
    if (!keepTable(on, own, el, was as TableElement)) return null
  } else if (el.type === 'chart' && changed) {
    if (!keepChart(on, own, el, was as ChartElement)) return null
  } else if (own.name === 'p:sp' || own.name === 'p:cxnSp') {
    if (!sameLayout(el, was, /<p:ph\b/.test(xml)) || !sameWay(own, el, was)) return null
    if (changed && hasEquation(xml) && !now.some((p) => p.type === 'text')) return null
    for (const [i, part] of now.entries()) {
      const body = child(own, 'p:txBody')
      if (body && !same(part.link, old[i]!.link) && onWords(part, old[i]!))
        for (const have of walk(body).filter((k) => k.name === 'a:hlinkClick'))
          relink(have, part, link)
      if (!(await keepPart(on, own, part, old[i]!, link))) return null
    }
    // an end glued elsewhere is glued once the page is written (rebindConnectors)
    if (el.type === 'line' && was.type === 'line')
      for (const end of walk(own).filter((k) => /^a:(st|end)Cxn$/.test(k.name))) {
        const which = end.name === 'a:stCxn' ? 'start' : 'end'
        if (!same(el.connector?.[which], was.connector?.[which])) removeEl(end)
      }
  } else if (changed) return null
  if (picture) reframe(own, el, was as ImageElement)
  for (const branch of branches) {
    const label = children(branch).flatMap((k) => children(k, 'p:cNvPr'))[0]
    if (label) relabel(label, el, was, link)
  }
  return picture && resized ? recut(serialize(root), el, was as ImageElement) : serialize(root)
}
