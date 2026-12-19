// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
/**
 * Arrange: z-order, group and ungroup, align and distribute, and moving slides. Pure
 * edits of a page or document (an immer draft or a plain object), shared by the editor's
 * commands (store/editorStore.svelte.ts) and the design ops (agent/arrange-ops.ts).
 */
import type { ArtboardDocument, CanvasElement, GroupElement, Page } from '../types'
import { elementAabb, unionRects } from './geometry'
import { ungroupInPlace, type UngroupDoc } from './ungroup'
import { groupDepth, MAX_GROUP_DEPTH } from './group-depth'
import { pageHeight } from './pages'
import { keepSections } from '../sections/sections'

export type AlignOp = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom'
export type ReorderOp = 'front' | 'back' | 'forward' | 'backward'

/**
 * Bring to front, send to back, or one step forward or backward: each element among its
 * siblings (its group's children or the page's), at any depth. In an auto layout the
 * in-flow children keep their order, which is the layout (docs/spec/agent-editors.md,
 * Arrange): an in-flow element moves past its out-of-flow siblings instead.
 */
export function reorderElements(page: Page, ids: string[], op: ReorderOp): void {
  const sel = new Set(ids)
  const visit = (owner: Page | GroupElement) => {
    const list = 'children' in owner ? owner.children : owner.elements
    if (list.some((e) => sel.has(e.id))) {
      const next = reorderList(list, sel, op, !!owner.autoLayout)
      if ('children' in owner) owner.children = next
      else owner.elements = next
    }
    for (const el of 'children' in owner ? owner.children : owner.elements)
      if (el.type === 'group') visit(el)
  }
  visit(page)
}

const inFlow = (el: CanvasElement) => !el.layout?.absolute && el.layout?.pin !== 'stay'

/** z-order of one list, as on a free page */
function reorderFree(list: CanvasElement[], sel: Set<string>, op: ReorderOp): CanvasElement[] {
  const selected = list.filter((e) => sel.has(e.id))
  const rest = list.filter((e) => !sel.has(e.id))
  if (op === 'front') return [...rest, ...selected]
  if (op === 'back') return [...selected, ...rest]
  const out = [...list]
  if (op === 'forward') {
    for (let i = out.length - 2; i >= 0; i--)
      if (sel.has(out[i]!.id) && !sel.has(out[i + 1]!.id))
        [out[i], out[i + 1]] = [out[i + 1]!, out[i]!]
  } else {
    for (let i = 1; i < out.length; i++)
      if (sel.has(out[i]!.id) && !sel.has(out[i - 1]!.id))
        [out[i], out[i - 1]] = [out[i - 1]!, out[i]!]
  }
  return out
}

function reorderList(
  list: CanvasElement[],
  sel: Set<string>,
  op: ReorderOp,
  auto: boolean,
): CanvasElement[] {
  if (!auto) return reorderFree(list, sel, op)
  // out-of-flow children move as on a free page: the flow order stays as it is
  const moved = reorderFree(
    list,
    new Set(list.filter((e) => sel.has(e.id) && !inFlow(e)).map((e) => e.id)),
    op,
  )
  const outs = moved.filter((e) => !inFlow(e))
  const flow = moved.filter(inFlow)
  // how many out-of-flow siblings each in-flow child is drawn above
  const above = new Map<CanvasElement, number>()
  let k = 0
  for (const e of moved)
    if (inFlow(e)) above.set(e, k)
    else k++
  for (const e of flow) {
    if (!sel.has(e.id)) continue
    const n = above.get(e)!
    above.set(
      e,
      op === 'front'
        ? outs.length
        : op === 'back'
          ? 0
          : op === 'forward'
            ? Math.min(outs.length, n + 1)
            : Math.max(0, n - 1),
    )
  }
  // the others keep their side of the moved ones
  let lo = 0
  for (const e of flow) {
    if (sel.has(e.id)) lo = above.get(e)!
    else above.set(e, Math.max(above.get(e)!, lo))
  }
  let hi = outs.length
  for (const e of [...flow].reverse()) {
    if (sel.has(e.id)) hi = above.get(e)!
    else above.set(e, Math.min(above.get(e)!, hi))
  }
  const next: CanvasElement[] = []
  let f = 0
  for (let j = 0; j <= outs.length; j++) {
    while (f < flow.length && above.get(flow[f]!)! <= j) next.push(flow[f++]!)
    if (j < outs.length) next.push(outs[j]!)
  }
  keepBreakpointOrder(list, next)
  return next
}

/**
 * At a breakpoint where a sibling has an `order`, the others are laid out by their index
 * (docs/spec/auto-layout.md): each one without an order there keeps its old index.
 */
function keepBreakpointOrder(before: CanvasElement[], after: CanvasElement[]): void {
  if (before.every((e, i) => after[i] === e)) return
  for (const bp of ['tablet', 'phone'] as const) {
    if (!before.some((e) => e.responsive?.[bp]?.order !== undefined)) continue
    before.forEach((e, i) => {
      if (e.responsive?.[bp]?.order !== undefined) return
      e.responsive = { ...e.responsive, [bp]: { ...e.responsive?.[bp], order: i } }
    })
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

/** Ungroup the groups among `ids` (any depth), keeping every element where it is drawn
 * (utils/ungroup.ts). Returns the freed children's ids. */
export function ungroupElements(doc: UngroupDoc, page: Page, ids: string[]): string[] {
  return ungroupInPlace(doc, page, ids)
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

/**
 * The page order after moving the pages at `indexes` together, in their order, to `slot`
 * (0 before the first page, `n` after the last); null when that changes nothing.
 */
export function movedOrder(n: number, indexes: number[], slot: number): number[] | null {
  const moving = [...new Set(indexes)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b)
  const set = new Set(moving)
  const rest = [...Array(n).keys()].filter((i) => !set.has(i))
  const at = slot - moving.filter((i) => i < slot).length
  const order = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  return order.every((v, i) => v === i) ? null : order
}

/** Move the pages at `indexes` together to `slot` (movedOrder); false when nothing moved. */
export function movePages(doc: ArtboardDocument, indexes: number[], slot: number): boolean {
  const order = movedOrder(doc.pages.length, indexes, slot)
  if (!order) return false
  keepSections(doc, new Set(indexes.map((i) => doc.pages[i]!.id)), true)
  doc.pages = order.map((i) => doc.pages[i]!)
  return true
}
