// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { TabStop } from '@gladoffice/docx-engine'

/**
 * A paragraph's tab stops as its `tabStops` attr holds them (JSON): direct stops, `clear`
 * entries and display-only stops (`inherited` from the style chain, `rel` from a w:ptab).
 * Anything unreadable is no stop at all, so a broken attr cannot make unbounded geometry.
 */
export function tabStopsOf(attr: unknown): TabStop[] {
  if (typeof attr !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(attr)
    return Array.isArray(parsed)
      ? parsed.filter(
          (stop): stop is TabStop =>
            !!stop && typeof stop === 'object' && Number.isFinite((stop as TabStop).pos),
        )
      : []
  } catch {
    return []
  }
}

/** A ruler edit makes the whole set direct (Word writes style-inherited stops
    out too). An inherited stop the user removed or moved needs a `clear` at its
    old position, or the style chain puts it back on reopen. Shared by the ruler
    and the agent's setTabStops. */
export function directTabStops(original: TabStop[], edited: TabStop[]): TabStop[] {
  const clears = original
    .filter((s) => s.inherited && !edited.some((e) => e.pos === s.pos))
    .map((s): TabStop => ({ pos: s.pos, val: 'clear' }))
  return [...edited.map(({ inherited: _inherited, ...s }) => s), ...clears].sort(
    (a, b) => a.pos - b.pos,
  )
}
