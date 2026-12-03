// SPDX-License-Identifier: Apache-2.0
/**
 * The Transpose dialog's Note values (docs/spec/music/editor.md, Transpose): the
 * `stretchRhythm` ops for the whole song or the selected spans, and the bar selection after
 * them, which follows the stretched bars.
 */
import type { BarRange, BarSelection } from './loop'
import type { BarSpan } from './suggest'

/**
 * One op per span, the later spans of a section first so the earlier keep their bar
 * numbers (a section played twice in the form gives the same span twice: once is enough);
 * the whole song without spans.
 */
export function stretchOps(spans: BarSpan[], factor: 2 | 0.5): Record<string, unknown>[] {
  const unique = [...new Map(spans.map((s) => [`${s.section}:${s.bar}`, s])).values()]
  unique.sort((a, b) => a.section.localeCompare(b.section) || b.bar - a.bar)
  const op = { op: 'stretchRhythm', factor }
  return unique.length ? unique.map((span) => ({ ...op, ...span })) : [op]
}

/** The selected bars after a stretch: from the same bar, as many more or fewer as were made. */
export function stretchedSelection(range: BarRange, before: number, after: number): BarSelection {
  return { anchor: range.from, focus: Math.max(range.from, range.to + after - before) }
}
