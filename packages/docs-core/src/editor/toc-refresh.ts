// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Transaction } from '@tiptap/pm/state'
import type { Block } from '@gladoffice/docx-engine'
import { chapterOf } from './toc-field'

/**
 * Backfill tocLine fieldDisplay pages from freshly measured pages.
 *
 * `targets` says which block each line names (`tocTargets`); `displayAt` gives the page
 * string of the block at a position, or undefined when it was not measured (its lines keep
 * their number). The caller formats via the owning section's pgNumType, so
 * Roman/letter/dashed numbers survive the refresh. A chapter number before the page
 * stays; `blocks` are the opened file's.
 *
 * Returns true when `tr` gained at least one node update.
 */
export function applyTocPageDisplays(
  tr: Transaction,
  targets: Map<number, number>,
  displayAt: (pos: number) => string | undefined,
  blocks: Block[] = [],
): boolean {
  for (const [pos, target] of targets) {
    const page = displayAt(target)
    if (page === undefined) continue
    const line = tr.doc.nodeAt(pos)!
    const { attrs } = line
    const right = chapterOf(line, blocks) + page
    if (right !== (attrs.fieldDisplay.right ?? ''))
      tr.setNodeMarkup(pos, undefined, {
        ...attrs,
        fieldDisplay: { ...attrs.fieldDisplay, right },
      })
  }
  return tr.docChanged
}
