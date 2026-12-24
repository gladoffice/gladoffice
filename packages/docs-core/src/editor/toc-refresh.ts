// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Transaction } from '@tiptap/pm/state'

/**
 * Marks a transaction that only shows layout results (contents page numbers after a
 * repagination): no one's edit, so the AI's Undo run does not count it as a later edit
 * (docs/spec/docs-shared-agent.md).
 */
export const LAYOUT_ONLY_META = 'gladofficeLayoutOnly'

/**
 * Backfill tocLine fieldDisplay pages from freshly measured pages.
 *
 * `targets` says which block each line names (`tocTargets`); `displayAt` gives the page
 * string of the block at a position, or undefined when it was not measured (its lines keep
 * their number). The caller formats via the owning section's pgNumType, so
 * Roman/letter/dashed numbers survive the refresh.
 *
 * Returns true when `tr` gained at least one node update; `tr` is then marked
 * `LAYOUT_ONLY_META`.
 */
export function applyTocPageDisplays(
  tr: Transaction,
  targets: Map<number, number>,
  displayAt: (pos: number) => string | undefined,
): boolean {
  for (const [pos, target] of targets) {
    const right = displayAt(target)
    const { attrs } = tr.doc.nodeAt(pos)!
    if (right !== undefined && right !== (attrs.fieldDisplay.right ?? ''))
      tr.setNodeMarkup(pos, undefined, {
        ...attrs,
        fieldDisplay: { ...attrs.fieldDisplay, right },
      })
  }
  if (tr.docChanged) tr.setMeta(LAYOUT_ONLY_META, true)
  return tr.docChanged
}
