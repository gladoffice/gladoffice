// SPDX-License-Identifier: Apache-2.0
/**
 * "Suggest chords from the melody" (docs/spec/music.md, Suggest chords): the core
 * `harmonize` op over the whole piece or the selected bars, previewed before it is applied.
 */
import { applyMusicOps, type ChordSlot, type MusicDoc } from '@gladoffice/music-core'

export interface BarSpan {
  section: string
  bar: number
  toBar: number
}

/**
 * The harmonize ops: per selected span, or in every section from its first to its last
 * bar with a melody note, so bars before and after the melody keep their chords.
 */
export function suggestOps(
  doc: MusicDoc,
  track: string,
  spans: BarSpan[] | null,
): Record<string, unknown>[] {
  if (spans) return spans.map((s) => ({ op: 'harmonize', ...s, track }))
  return doc.sections.flatMap((s) => {
    const sung = s.bars.flatMap((b, i) =>
      b.notes[track]?.some((e) => e.pitch !== null) ? [i + 1] : [],
    )
    return sung.length
      ? [{ op: 'harmonize', section: s.id, bar: sung[0]!, toBar: sung.at(-1)!, track }]
      : []
  })
}

export interface ChordPreview {
  ops: Record<string, unknown>[]
  /** the suggested chords by `section:bar`, for the bars the ops replace */
  chords: Map<string, ChordSlot[]>
}

/** What the ops would write, without changing the score; null when there is nothing to suggest. */
export function previewChords(doc: MusicDoc, ops: Record<string, unknown>[]): ChordPreview | null {
  if (!ops.length) return null
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) return null
  const chords = new Map<string, ChordSlot[]>()
  for (const op of ops) {
    const section = result.doc.sections.find((s) => s.id === op.section)!
    const first = (op.bar as number | undefined) ?? 1
    const last = (op.toBar as number | undefined) ?? section.bars.length
    for (let b = first; b <= last; b++)
      chords.set(`${section.id}:${b}`, section.bars[b - 1]!.chords ?? [])
  }
  return { ops, chords }
}
