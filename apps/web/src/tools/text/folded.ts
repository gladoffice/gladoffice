// SPDX-License-Identifier: Apache-2.0
import type { ComparedRow } from '@gladoffice/tools-core/text'

/** A row, or in place of `hidden` unchanged ones the button that shows them; `at` is the first's place. */
export type Shown =
  { at: number; row: ComparedRow; hidden?: undefined } | { at: number; hidden: number }

/** unchanged lines that stay beside a change */
const CONTEXT = 3
/** a button for a line or two would take the place they need */
const WORTH_FOLDING = 3

/** The rows with long runs of unchanged lines folded, but for those `opened` (by their `at`). */
export function folded(rows: ComparedRow[], opened: ReadonlySet<number>): Shown[] {
  const shown: Shown[] = []
  for (let at = 0; at < rows.length;) {
    let end = at
    while (rows[end]?.kind === 'same') end++
    const from = at === 0 ? 0 : at + CONTEXT
    const to = end === rows.length ? end : end - CONTEXT
    if (to - from >= WORTH_FOLDING && !opened.has(from)) {
      for (; at < from; at++) shown.push({ at, row: rows[at]! })
      shown.push({ at, hidden: to - from })
      at = to
    }
    // the rest of the run, or the one row that differs
    for (end = Math.max(end, at + 1); at < end && at < rows.length; at++)
      shown.push({ at, row: rows[at]! })
  }
  return shown
}
