// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
/**
 * Arrange: z-order, group and ungroup, align and distribute, and moving slides. Pure
 * edits of a page or document (an immer draft or a plain object), shared by the editor's
 * commands (store/editorStore.svelte.ts) and the design ops (agent/arrange-ops.ts).
 */
import type { ArtboardDocument, GroupElement, Page } from '../types'
import { elementAabb, rectCenter, rotatePoint, unionRects } from './geometry'
import { groupDepth, MAX_GROUP_DEPTH } from './group-depth'
import { pageHeight } from './pages'
import { keepSections } from '../sections/sections'

export type AlignOp = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom'
export type ReorderOp = 'front' | 'back' | 'forward' | 'backward'

/** Bring to front, send to back, or one step forward or backward (top-level elements). */
export function reorderElements(page: Page, ids: string[], op: ReorderOp): void {
  const sel = new Set(ids)
  // operate on top-level order; nested children keep their group order
  const list = page.elements
  const selected = list.filter((e) => sel.has(e.id))
  if (!selected.length) return
  const rest = list.filter((e) => !sel.has(e.id))
  if (op === 'front') {
    page.elements = [...rest, ...selected]
  } else if (op === 'back') {
    page.elements = [...selected, ...rest]
  } else if (op === 'forward') {
    for (let i = list.length - 2; i >= 0; i--) {
      if (sel.has(list[i]!.id) && !sel.has(list[i + 1]!.id)) {
        ;[list[i], list[i + 1]] = [list[i + 1]!, list[i]!]
      }
    }
  } else {
    for (let i = 1; i < list.length; i++) {
      if (sel.has(list[i]!.id) && !sel.has(list[i - 1]!.id)) {
        ;[list[i], list[i - 1]] = [list[i - 1]!, list[i]!]
      }
    }
  }
}

/**
 * Group the top-level elements `ids` (at least two) as `groupId`, where the topmost of
 * them was; false when fewer than two of them are top-level elements of the page, or
 * when the new group would nest deeper than a design file may hold.
 */
export function groupElements(page: Page, ids: string[], groupId: string): boolean {
  const sel = new Set(ids)
  const members = page.elements.filter((e) => sel.has(e.id))
  if (members.length < 2) return false
  if (members.some((m) => groupDepth(m) >= MAX_GROUP_DEPTH)) return false
  const bbox = unionRects(members.map(elementAabb))
  const topIndex = page.elements.findIndex((e) => e.id === members[members.length - 1]!.id)
  const children = members.map((m) => ({ ...m, x: m.x - bbox.x, y: m.y - bbox.y }))
  const group: GroupElement = {
    id: groupId,
    type: 'group',
    x: bbox.x,
    y: bbox.y,
    width: bbox.width,
    height: bbox.height,
    rotation: 0,
    opacity: 1,
    children,
  }
  page.elements = page.elements.filter((e) => !sel.has(e.id))
  const insertAt = Math.min(topIndex - (members.length - 1), page.elements.length)
  page.elements.splice(Math.max(0, insertAt), 0, group)
  return true
}

/** Ungroup the top-level groups among `ids`: their children take the group's place,
 * rotation and opacity. Returns the freed children's ids. */
export function ungroupElements(page: Page, ids: string[]): string[] {
  const freed: string[] = []
  for (const id of ids) {
    const idx = page.elements.findIndex((e) => e.id === id)
    if (idx < 0) continue
    const el = page.elements[idx]!
    if (el.type !== 'group') continue
    const gCenter = rectCenter(el)
    const children = el.children.map((c) => {
      const abs = { ...c, x: c.x + el.x, y: c.y + el.y }
      if (el.rotation) {
        const cCenter = rectCenter(abs)
        const moved = rotatePoint(cCenter, gCenter, el.rotation)
        abs.x += moved.x - cCenter.x
        abs.y += moved.y - cCenter.y
        abs.rotation = (abs.rotation + el.rotation) % 360
      }
      abs.opacity = abs.opacity * el.opacity
      return abs
    })
    page.elements.splice(idx, 1, ...children)
    freed.push(...children.map((c) => c.id))
  }
  return freed
}

/**
 * Align the top-level elements `ids` (children move with their groups): to the page, or
 * to the box around them. By default one element aligns to the page, several to their box.
 */
export function alignElements(
  doc: Pick<ArtboardDocument, 'width' | 'height'>,
  page: Page,
  ids: string[],
  op: AlignOp,
  to?: 'page' | 'selection',
): void {
  const sel = new Set(ids)
  const els = page.elements.filter((e) => sel.has(e.id))
  if (!els.length) return
  const ref =
    (to ?? (els.length === 1 ? 'page' : 'selection')) === 'page'
      ? { x: 0, y: 0, width: doc.width, height: pageHeight(doc, page) }
      : unionRects(els.map(elementAabb))
  for (const el of els) {
    const box = elementAabb(el)
    let dx = 0
    let dy = 0
    if (op === 'left') dx = ref.x - box.x
    if (op === 'centerH') dx = ref.x + ref.width / 2 - (box.x + box.width / 2)
    if (op === 'right') dx = ref.x + ref.width - (box.x + box.width)
    if (op === 'top') dy = ref.y - box.y
    if (op === 'centerV') dy = ref.y + ref.height / 2 - (box.y + box.height / 2)
    if (op === 'bottom') dy = ref.y + ref.height - (box.y + box.height)
    el.x += dx
    el.y += dy
  }
}

/** Distribute three or more top-level elements evenly between the outermost two. */
export function distributeElements(page: Page, ids: string[], axis: 'h' | 'v'): void {
  const sel = new Set(ids)
  const els = page.elements.filter((e) => sel.has(e.id))
  if (els.length < 3) return
  const boxes = els.map((el) => ({ el, box: elementAabb(el) }))
  const key = axis === 'h' ? 'x' : 'y'
  const size = axis === 'h' ? 'width' : 'height'
  boxes.sort((a, b) => a.box[key] - b.box[key])
  const first = boxes[0]!
  const last = boxes[boxes.length - 1]!
  const totalSize = boxes.reduce((s, b) => s + b.box[size], 0)
  const span = last.box[key] + last.box[size] - first.box[key]
  const gap = (span - totalSize) / (boxes.length - 1)
  let cursor = first.box[key] + first.box[size] + gap
  for (let i = 1; i < boxes.length - 1; i++) {
    const b = boxes[i]!
    b.el[key] += cursor - b.box[key]
    cursor += b.box[size] + gap
  }
}

/** Move page `from` to index `to`; a section it started starts at its next slide. */
export function movePage(doc: ArtboardDocument, from: number, to: number): void {
  keepSections(doc, new Set([doc.pages[from]!.id]), true)
  const [pg] = doc.pages.splice(from, 1)
  doc.pages.splice(to, 0, pg!)
}
