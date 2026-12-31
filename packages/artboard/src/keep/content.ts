// SPDX-License-Identifier: Apache-2.0
// The content of a page (docs/spec/template-semantics.md, Keeping content): its elements
// with a role, in reading order, without their design: text keeps paragraphs, list levels
// and inline emphasis; pictures keep their crop focus and zoom; tables, charts and media
// are kept whole; collections keep their items. Each keeps the animations, and a picture
// the filters and recolour, the user set by hand (`custom`).
import type { ElementRole, PageRole, SectionKind } from '../roles'
import { baseStyle, resolveStyle, textParagraphs } from '../text/runs'
import type {
  CanvasElement,
  ElementAnimation,
  ElementLink,
  GroupElement,
  ImageElement,
  NumberStyle,
  Page,
  TextElement,
} from '../types'
import { cropGeometry } from '../utils/crop'
import { isSample } from '../utils/sample'
import { holdsOwn, itemSlots, pageRoles, type Box, type Slot } from './infer'

/** the inline emphasis a run keeps on a new design */
interface ContentRun {
  text: string
  bold?: true
  italic?: true
  underline?: true
  href?: string
}

export interface ContentParagraph {
  level?: number
  rtl?: true
  runs: ContentRun[]
}

/** the animations the user set on an element by hand, and the `custom` marks of them */
export interface Motion {
  animation?: ElementAnimation
  animations?: ElementAnimation[]
  custom?: string[]
}

export interface ContentText {
  kind: 'text'
  role: ElementRole
  box: Box
  /** the text box it was, unless it was made from several */
  el?: TextElement
  motion?: Motion
  paragraphs: ContentParagraph[]
  /** plain text, paragraphs joined by \n */
  text: string
  list?: { style: 'bullet' | 'number'; numberStyle?: NumberStyle; numberStart?: number }
  link?: ElementLink
  /** the entry of the page it belongs to (an item group outside a collection) */
  card?: Box
}

export interface ContentPicture {
  kind: 'picture'
  role: ElementRole
  box: Box
  el: ImageElement
  own: boolean
  /** the centre of what the picture showed, as fractions of the picture */
  focus: { x: number; y: number }
  /** its size over the size that just covers its box, at least 1 */
  zoom: number
}

/** kept whole: a table, chart, video, icon, QR code or equation */
export interface ContentObject {
  kind: 'object'
  role: ElementRole
  box: Box
  el: CanvasElement
  own: boolean
}

export interface ContentCollection {
  kind: 'collection'
  role: 'collection'
  box: Box
  el: CanvasElement
  motion?: Motion
  items: ContentItem[][]
}

export type ContentItem = (ContentText | ContentPicture | ContentObject | ContentCollection) & {
  /** the kind of the website band it was in */
  section?: SectionKind
}

export interface PageContent {
  role?: PageRole
  ownRole: boolean
  items: ContentItem[]
  /** the user's drawings, which travel as they are */
  things: CanvasElement[]
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

const some = (item: ContentItem, is: (part: ContentItem) => boolean): boolean =>
  item.kind === 'collection' ? item.items.flat().some((part) => some(part, is)) : is(item)

/** the user's: anything but a template's sample as it came (Samples) */
export const isOwn = (item: ContentItem) =>
  some(item, (i) => ('own' in i ? i.own : !i.el || !isSample(i.el)))

/** some of the template's sample words are still there: the page is not finished */
export const holdsSample = (item: ContentItem) =>
  some(item, (i) => i.kind === 'text' && !isOwn(i) && /\p{L}{2}/u.test(i.text))

/** the animations the user set on the element by hand, if any (a template's are not theirs) */
export function motionOf(el: CanvasElement): Motion | undefined {
  const marks = el.custom?.filter((k) => k === 'animation' || k === 'animations')
  if (!marks?.length) return undefined
  return copy({
    ...(el.animation ? { animation: el.animation } : {}),
    ...(el.animations?.length ? { animations: el.animations } : {}),
    custom: marks,
  })
}

function textContent(el: TextElement, role: ElementRole, box: Box): ContentText {
  const base = baseStyle(el)
  const paragraphs = textParagraphs(el).map((p) => ({
    ...(p.level ? { level: p.level } : {}),
    ...(p.rtl ? { rtl: true as const } : {}),
    runs: p.runs.map((r) => {
      const s = resolveStyle(el, r)
      return {
        text: r.text,
        ...(s.fontWeight >= 600 && base.fontWeight < 600 ? { bold: true as const } : {}),
        ...(s.italic && !base.italic ? { italic: true as const } : {}),
        ...(s.underline && !base.underline ? { underline: true as const } : {}),
        ...(r.href ? { href: r.href } : {}),
      }
    }),
  }))
  const style = el.listStyle && el.listStyle !== 'none' ? el.listStyle : undefined
  const motion = motionOf(el)
  return {
    kind: 'text',
    role,
    box,
    el,
    ...(motion ? { motion } : {}),
    paragraphs,
    text: el.text,
    ...(style
      ? {
          list: {
            style,
            ...(el.numberStyle ? { numberStyle: el.numberStyle } : {}),
            ...(el.numberStart ? { numberStart: el.numberStart } : {}),
          },
        }
      : {}),
    ...(el.link ? { link: el.link } : {}),
  }
}

/** the centre of what the picture shows, as fractions of the whole picture */
function pictureFocus(el: ImageElement): { x: number; y: number } {
  const { imgW, imgH, left, top } = cropGeometry(el)
  const f = (v: number) => Math.min(1, Math.max(0, v))
  return { x: f((el.width / 2 - left) / imgW), y: f((el.height / 2 - top) / imgH) }
}

/**
 * How far the picture is zoomed in: its size over the size that just covers its box (a
 * PowerPoint stretch crop included), at least 1, so it covers any frame it goes to.
 */
function pictureZoom(el: ImageElement): number {
  const { imgW, imgH } = cropGeometry(el)
  const zoom = Math.min(imgW / el.width, imgH / el.height)
  return Number.isFinite(zoom) ? Math.max(1, Math.round(zoom * 1e4) / 1e4) : 1
}

function item(slot: Slot, page: Box, copies: Map<TextElement, TextElement>): ContentItem | null {
  const { el, role, box } = slot
  if (slot.items && el.type === 'group') {
    const children = el.children.filter((c) => slot.items!.some((i) => i === c) || !holdsOwn(c))
    const items = slot.items.map((g: GroupElement) =>
      itemSlots(g, { x: box.x, y: box.y }, 'source', page, copies)
        .map((s) => item(s, page, copies))
        .filter((i): i is ContentItem => !!i),
    )
    const motion = motionOf(el)
    return {
      kind: 'collection',
      role: 'collection',
      box,
      el: { ...copy({ ...el, children }), x: box.x, y: box.y },
      ...(motion ? { motion } : {}),
      items: items.filter((i) => i.length),
    }
  }
  if (el.type === 'text')
    return { ...textContent(el, role, box), ...(slot.card ? { card: slot.card } : {}) }
  // asked here, once: a copy's picture would be hashed again
  const own = !isSample(el)
  if (el.type === 'image' && role === 'picture' && !el.generated && !el.equation && !el.zoom)
    return {
      own,
      kind: 'picture',
      role,
      box,
      el: copy(el),
      focus: pictureFocus(el),
      zoom: pictureZoom(el),
    }
  if (el.type === 'group') return null
  return { kind: 'object', own, role, box, el: { ...copy(el), x: box.x, y: box.y } }
}

/** A page's content in reading order. */
export function pageContent(
  page: Page,
  size: { width: number; height: number },
  index: number,
  count: number,
): PageContent {
  const roles = pageRoles(page, size, 'source', index, count)
  const area = { x: 0, y: 0, width: size.width, height: page.height ?? size.height }
  return {
    ...(roles.role ? { role: roles.role } : {}),
    ownRole: roles.ownRole,
    things: copy(roles.things),
    items: roles.slots.flatMap((s) => {
      const i = item(s, area, roles.copies)
      return i ? [s.section ? { ...i, section: s.section } : i] : []
    }),
  }
}

/** a content item's plain text (what goes to the notes) */
export function plainText(item: ContentItem): string {
  if (item.kind === 'text') return item.text.trim()
  if (item.kind === 'collection')
    return item.items
      .map((i) => i.map(plainText).filter(Boolean).join(' — '))
      .filter(Boolean)
      .join('\n')
  return ''
}
