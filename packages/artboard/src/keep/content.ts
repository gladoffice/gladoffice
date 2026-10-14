// SPDX-License-Identifier: Apache-2.0
// The content of a page (docs/spec/template-semantics.md, Keeping content): its elements
// with a role, in reading order, without their design: text keeps paragraphs, list levels
// and inline emphasis; pictures keep their crop focus; tables, charts and media are kept
// whole; collections keep their items.
import type { ElementRole, PageRole } from '../roles'
import { baseStyle, resolveStyle, textParagraphs } from '../text/runs'
import type {
  CanvasElement,
  ElementLink,
  GroupElement,
  ImageElement,
  NumberStyle,
  Page,
  TextElement,
} from '../types'
import { cropGeometry } from '../utils/crop'
import { itemSlots, pageRoles, type Box, type Side, type Slot } from './infer'

/** the inline emphasis a run keeps on a new design */
export interface ContentRun {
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

export interface ContentText {
  kind: 'text'
  role: ElementRole
  box: Box
  paragraphs: ContentParagraph[]
  /** plain text, paragraphs joined by \n */
  text: string
  list?: { style: 'bullet' | 'number'; numberStyle?: NumberStyle; numberStart?: number }
  link?: ElementLink
}

export interface ContentPicture {
  kind: 'picture'
  role: ElementRole
  box: Box
  el: ImageElement
  /** the centre of what the picture showed, as fractions of the picture */
  focus: { x: number; y: number }
}

/** kept whole: a table, chart, video, icon, QR code or equation */
export interface ContentObject {
  kind: 'object'
  role: ElementRole
  box: Box
  el: CanvasElement
}

export interface ContentCollection {
  kind: 'collection'
  role: 'collection'
  box: Box
  items: ContentItem[][]
}

export type ContentItem = ContentText | ContentPicture | ContentObject | ContentCollection

export interface PageContent {
  role?: PageRole
  ownRole: boolean
  items: ContentItem[]
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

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
  return {
    kind: 'text',
    role,
    box,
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
export function pictureFocus(el: ImageElement): { x: number; y: number } {
  const { imgW, imgH, left, top } = cropGeometry(el)
  const f = (v: number) => Math.min(1, Math.max(0, v))
  return { x: f((el.width / 2 - left) / imgW), y: f((el.height / 2 - top) / imgH) }
}

function item(slot: Slot, page: Box): ContentItem | null {
  const { el, role, box } = slot
  if (slot.items) {
    const items = slot.items.map((g: GroupElement) =>
      itemSlots(g, { x: box.x, y: box.y }, 'source', page)
        .map((s) => item(s, page))
        .filter((i): i is ContentItem => !!i),
    )
    return { kind: 'collection', role: 'collection', box, items: items.filter((i) => i.length) }
  }
  if (el.type === 'text') return textContent(el, role, box)
  if (el.type === 'image' && role === 'picture' && !el.generated && !el.equation && !el.zoom)
    return { kind: 'picture', role, box, el: copy(el), focus: pictureFocus(el) }
  if (el.type === 'group') return null
  return { kind: 'object', role, box, el: { ...copy(el), x: box.x, y: box.y } }
}

/** A page's content in reading order. */
export function pageContent(
  page: Page,
  size: { width: number; height: number },
  index: number,
  count: number,
  side: Side = 'source',
): PageContent {
  const roles = pageRoles(page, size, side, index, count)
  const area = { x: 0, y: 0, width: size.width, height: page.height ?? size.height }
  return {
    ...(roles.role ? { role: roles.role } : {}),
    ownRole: roles.ownRole,
    items: roles.slots.map((s) => item(s, area)).filter((i): i is ContentItem => !!i),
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
