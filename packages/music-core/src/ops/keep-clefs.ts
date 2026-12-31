// SPDX-License-Identifier: Apache-2.0
/** The clefs of bars that ops copy, add and delete (docs/spec/music/format-ops.md, Clef changes). */
import { hasClefs, heldClefs, setBarClef, type HeldClefs } from '../clefs'
import type { Bar, MusicDoc, TrackClef } from '../model'
import { trackClef } from '../tracks'

/** Gives copied bars the clefs their notes are read in; `keepClefs` drops those that hold anyway. */
export function copyClefs(doc: MusicDoc, from: Bar[], to: Bar[]): void {
  if (!hasClefs(doc)) return
  const all = heldClefs(doc)
  for (const { id, kind } of doc.tracks) {
    const base = trackClef(doc, id)
    if (kind !== 'notes' || base === 'percussion') continue
    from.forEach((bar, i) => setBarClef(to[i]!, id, all.get(bar)?.held[id] ?? base))
  }
}

/**
 * After an op that adds, copies or deletes bars: every bar that was there is still read in the
 * clef it was, and a change the op wrote where that clef holds anyway goes. `tracks`: those
 * before the op.
 */
export function keepClefs(doc: MusicDoc, before: HeldClefs, tracks: string[]): void {
  const bars = doc.sections.flatMap((s) => s.bars)
  const changed = new Set(
    [...bars.map((b) => b.clefs), ...[...before.values()].map((b) => b.own)].flatMap((clefs) =>
      clefs ? Object.keys(clefs) : [],
    ),
  )
  for (const id of changed) {
    const base = trackClef(doc, id)
    if (base === 'percussion' || !tracks.includes(id) || !doc.tracks.some((t) => t.id === id))
      continue
    let now: TrackClef = base
    for (const bar of bars) {
      const was = before.get(bar)
      const own = bar.clefs?.[id]
      const want = own ?? (was ? (was.held[id] ?? base) : now)
      if (own ? own === now && was?.own?.[id] !== own : want !== now)
        setBarClef(bar, id, own ? undefined : want)
      now = want
    }
  }
}
