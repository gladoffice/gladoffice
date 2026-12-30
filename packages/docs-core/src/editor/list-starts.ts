// SPDX-License-Identifier: Apache-2.0
// The numbers of an HTML list (`<ol start>`, `<li value>`) in Docs' own numbering
// (docs/spec/docs-shared-agent.md, Numbers of an HTML list).
import type { NumberingDef } from '@gladoffice/docx-engine'
import type { Transaction } from '@tiptap/pm/state'
import { computeListMarkerInfos, type ListItemRef } from './numbering'

/** Word's limit of a w:startOverride */
const MAX_NUMBER = 32_767

/** A number as HTML writes it, or null for none that Word can count from. */
export function listNumber(value: string | null | undefined): number | null {
  const number = /^\s*\d+/.test(value ?? '') ? parseInt(value!, 10) : NaN
  return number <= MAX_NUMBER ? number : null
}

/**
 * Notes on each item (`data-glad-number`) the number its list sets for it. A `start` of 1 sets none:
 * Word writes it on every list it copies, and a list without one goes on with the list before it.
 */
export function numberListItems(root: ParentNode): void {
  for (const list of root.querySelectorAll('ol')) {
    let next = listNumber(list.getAttribute('start'))
    if (next === 1) next = null
    for (const item of list.children) {
      if (item.localName !== 'li') continue
      next = listNumber(item.getAttribute('value')) ?? next
      if (next !== null) item.setAttribute('data-glad-number', String(next++))
    }
  }
}

/** A new list over the definition of `def` whose level `ilvl` starts at `value`; its numId */
export type ListRestart = (def: NumberingDef, ilvl: number, value: number) => string

/**
 * Takes the numbers off the new items (`setNumber`), and where one is not what the item shows
 * anyway, its list restarts there. As with Set Numbering Value the items after it go along, so
 * that they stay one list.
 */
export function settleListNumbers(
  tr: Transaction,
  defs: () => Map<string, NumberingDef>,
  restart: ListRestart,
): void {
  const items: Array<ListItemRef & { pos: number; set: number | null }> = []
  tr.doc.descendants((node, pos) => {
    const { attrs } = node
    const list = node.type.name === 'docListItem' ? attrs : attrs.strayList
    if (!list) return
    const [ilvl, set] = [Number(list.ilvl) || 0, list.setNumber ?? null]
    items.push({ numId: list.numId, ilvl, deleted: !!attrs.paraMarkDel, pos, set })
  })
  if (items.every(({ set }) => set === null)) return
  let shown = computeListMarkerInfos(items, defs())
  items.forEach(({ numId, ilvl, deleted, pos, set }, i) => {
    if (set === null) return
    tr.setNodeAttribute(pos, 'setNumber', null)
    if (deleted || !numId || !shown[i] || shown[i].value === set) return
    const restarted = restart(defs().get(numId)!, ilvl, set)
    for (const item of items.slice(i)) {
      if (item.numId !== numId || tr.doc.nodeAt(item.pos)?.type.name !== 'docListItem') continue
      item.numId = restarted
      tr.setNodeAttribute(item.pos, 'numId', restarted)
    }
    shown = computeListMarkerInfos(items, defs())
  })
}
