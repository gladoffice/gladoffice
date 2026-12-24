// SPDX-License-Identifier: Apache-2.0
/**
 * The Transpose dialog's Note values (docs/spec/music/editor.md, Transpose): the
 * `stretchRhythm` ops for the whole song or the selected spans, the bar selection after
 * them, which covers the stretched bars, and its end when the stretch is undone.
 */
import { untrack } from 'svelte'
import type { MusicDoc } from '@gladoffice/music-core'
import type { BarRange, BarSelection } from './loop'
import type { BarSpan } from './suggest'

/**
 * One op per span, the later spans of a section first so the earlier keep their bar
 * numbers (a section played twice in the form gives the same span twice: once is enough);
 * the whole song without spans.
 */
export function stretchOps(spans: BarSpan[], factor: 2 | 0.5): Record<string, unknown>[] {
  const unique = [...new Map(spans.map((s) => [`${s.section}:${s.bar}`, s])).values()]
  unique.sort((a, b) => a.section.localeCompare(b.section, 'en') || b.bar - a.bar)
  const op = { op: 'stretchRhythm', factor }
  return unique.length ? unique.map((span) => ({ ...op, ...span })) : [op]
}

/**
 * The selected bars after a stretch: from the same bar, grown or shrunk by the bars the
 * stretch made or merged in the spans' sections (each counted once, however often the form
 * plays it).
 */
export function stretchedSelection(
  range: BarRange,
  spans: BarSpan[],
  before: MusicDoc,
  after: MusicDoc,
): BarSelection {
  const bars = (doc: MusicDoc, id: string) =>
    doc.sections.find((s) => s.id === id)?.bars.length ?? 0
  const delta = [...new Set(spans.map((s) => s.section))].reduce(
    (sum, id) => sum + bars(after, id) - bars(before, id),
    0,
  )
  return { anchor: range.from, focus: Math.max(range.from, range.to + delta) }
}

/**
 * Ends a stretched bar selection once its stretch is undone (its step left the history),
 * so Delete never reaches bars the selection no longer means. Call it while the editor is
 * set up; `hold` after each stretch that selects bars.
 */
export function stretchFollower(
  history: { readonly revision: number; latestSteps(count: number): number[] },
  selection: () => BarSelection | null,
  clear: () => void,
): { hold(step: number, held: BarSelection): void } {
  let held: { step: number; selection: BarSelection } | null = null
  $effect(() => {
    void history.revision
    untrack(() => {
      if (!held) return
      // the history keeps 200 steps: a stretch outside them cannot be undone any more
      const kept = history.latestSteps(200).includes(held.step)
      if (!kept && selection() === held.selection) clear()
      if (!kept || selection() !== held.selection) held = null
    })
  })
  return { hold: (step, selection) => void (held = { step, selection }) }
}
