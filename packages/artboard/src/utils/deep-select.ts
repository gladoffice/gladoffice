// SPDX-License-Identifier: Apache-2.0
/**
 * Selecting inside groups, as Figma does (docs/spec/editors.md, Selecting inside groups).
 * The entered group is not stored: it is the common parent of the selection.
 */
import { isGraphLayout } from '@gladoffice/diagram-core'
import { graphNodeOf, isDiagram, isHiddenCount } from '../smartart/find'
import type { CanvasElement, GroupElement, Page } from '../types'

/** the elements from the top level down to `id` (empty when it is not on the page) */
export function pathTo(page: Page, id: string): CanvasElement[] {
  const path: CanvasElement[] = []
  const visit = (els: CanvasElement[]): boolean => {
    for (const el of els) {
      path.push(el)
      if (el.id === id) return true
      if (el.type === 'group' && visit(el.children)) return true
      path.pop()
    }
    return false
  }
  return visit(page.elements) ? path : []
}

/** the group holding every selected element, or null (top level, mixed or nothing) */
export function enteredGroup(page: Page, selection: readonly string[]): GroupElement | null {
  let parent: GroupElement | null | undefined
  for (const id of selection) {
    const path = pathTo(page, id)
    if (!path.length) return null
    const p = path.length > 1 ? (path[path.length - 2] as GroupElement) : null
    if (parent === undefined) parent = p
    else if (parent?.id !== p?.id) return null
  }
  return parent ?? null
}

/**
 * The element a click on `rawId` (the element under the pointer) selects, with `scope`
 * entered: its child on the way to `rawId`, or at the level of the closest group that holds
 * both. Null: empty space inside the entered group. `deep` (Ctrl/⌘) selects `rawId` itself.
 */
export function clickTarget(
  page: Page,
  rawId: string,
  scope: string | null,
  deep = false,
): string | null {
  const path = pathTo(page, rawId)
  if (!path.length) return null
  if (deep) return rawId
  const around = scope ? pathTo(page, scope) : []
  let shared = 0
  while (shared < path.length && shared < around.length && path[shared] === around[shared]) shared++
  const target = path[shared]
  // the number of a diagram's hidden nodes opens them at a click, wherever the diagram is picked
  const over = path.at(-2)
  if (over && target === over && isHiddenCount(over as GroupElement, rawId)) return rawId
  return target?.id ?? null
}

type DoubleClick =
  /** select this element (one level deeper) */
  | { kind: 'select'; id: string }
  /** edit this text in place */
  | { kind: 'edit'; id: string }
  /** the element's own double-click (text, table, picture, chart …) */
  | { kind: 'open'; id: string }

const editable = (el: CanvasElement | undefined) => el?.type === 'text' && !el.field && !el.locked

/**
 * What a double-click on `rawId` does. `before` is the selection before the gesture's first
 * click: a group selected then edits a text under the pointer anywhere inside it.
 */
export function doubleClick(
  page: Page,
  rawId: string,
  scope: string | null,
  before: readonly string[],
  deep = false,
): DoubleClick | null {
  const id = clickTarget(page, rawId, scope, deep)
  if (!id) return null
  const path = pathTo(page, rawId)
  const count = isHiddenCount(path.at(-2) as GroupElement | undefined, rawId)
  if (count && id === rawId) return { kind: 'select', id }
  const at = path.findIndex((el) => el.id === id)
  const el = path[at]!
  if (el.type !== 'group') return { kind: 'open', id }
  const raw = path[path.length - 1]
  const selectedAround = path.some((g, i) => i <= at && g.type === 'group' && before.includes(g.id))
  if (editable(raw) && selectedAround && !count) return { kind: 'edit', id: rawId }
  const next = path[at + 1]
  return next ? { kind: 'select', id: next.id } : null
}

/**
 * What a drag on `id` or the arrow keys move: the selection, or `id` alone; a mind map's or a
 * flowchart's node has no place of its own, so its diagram moves (docs/spec/diagrams.md, Editing).
 */
export function moveTargets(page: Page, selection: readonly string[], id: string): string[] {
  const ids = selection.includes(id) ? selection : [id]
  return [...new Set(ids.map((i) => graphNodeOf(page.elements, i)?.group.id ?? i))]
}

/** Esc: the selection's parent group, or nothing at the top level */
export function escapeTarget(page: Page, selection: readonly string[]): string[] {
  const parent = enteredGroup(page, selection)
  return parent ? [parent.id] : []
}

/** Enter on one selected group: its first visible child (null: Enter does something else) */
export function firstChild(page: Page, selection: readonly string[]): string | null {
  if (selection.length !== 1) return null
  const el = pathTo(page, selection[0]!).at(-1)
  if (el?.type !== 'group') return null
  // a mind map's or a flowchart's node, not a link's line
  const graph = isDiagram(el) && isGraphLayout(el.diagram.layout)
  return el.children.find((c) => !c.hidden && !(graph && c.type !== 'text'))?.id ?? null
}
