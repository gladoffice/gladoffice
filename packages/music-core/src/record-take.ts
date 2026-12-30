// SPDX-License-Identifier: Apache-2.0
/**
 * A take played along on a MIDI keyboard, onto the score's grid (docs/spec/music/editor.md,
 * Recording): seconds of playback to notes of the written bars, as `addNotesAt` ops.
 */
import { arrange, beatAt } from './arrange'
import { TICKS_PER_QUARTER, TICKS_PER_WHOLE, type MusicDoc, type VoiceNo } from './model'
import { applyMusicOps } from './ops'

/** A key held from `start` to `end`, in seconds of playback. */
export interface PlayedKey {
  pitch: number
  vel: number
  start: number
  end: number
}

/** Keys pressed this close together are one chord, however the grid would round them. */
const CHORD_SECONDS = 0.035
/** the most notes one `addNotesAt` takes (ops/schemas.ts) */
const OP_NOTES = 2000

export function takeNotes(
  doc: MusicDoc,
  keys: PlayedKey[],
  {
    track,
    voice,
    grid,
    from,
  }: {
    track: string
    voice: VoiceNo
    grid: 8 | 16 | 32
    /** where the take starts: a key of the count-in, half a step before it, is not in it */
    from: number
  },
): { ops: unknown[]; skipped: number } {
  const arrangement = arrange(doc)
  const { bars } = arrangement
  const step = TICKS_PER_WHOLE / grid
  const snap = (ticks: number) => Math.round(ticks / step) * step
  const tickAt = (seconds: number) => beatAt(arrangement, seconds) * TICKS_PER_QUARTER
  const barFrom = (i: number) => bars[i]!.start * TICKS_PER_QUARTER
  const barTicks = (i: number) => bars[i]!.beats * TICKS_PER_QUARTER
  const barTo = (i: number) => barFrom(i) + barTicks(i)

  const notes: { pass: number; pitch: number; vel: number; at: number; ticks: number }[] = []
  let chord = -Infinity
  for (const key of [...keys].sort((a, b) => a.start - b.start)) {
    if (key.start - chord > CHORD_SECONDS) chord = key.start
    if (tickAt(chord) < tickAt(from) - step / 2) continue
    const onset = Math.max(tickAt(chord), tickAt(from))
    // the last half step before a bar line belongs to the next bar's first beat, but never
    // more than half of a short pickup
    const early = (i: number) => Math.min(step, i ? barTicks(i - 1) : step) / 2
    const pass = bars.filter((_, i) => barFrom(i) <= onset + early(i)).length - 1
    const at = Math.max(0, snap(onset - barFrom(pass)))
    // a held key ends where the written bars stop following one another
    let last = pass
    while (
      bars[last + 1]?.section === bars[pass]!.section &&
      bars[last + 1]!.bar === bars[last]!.bar + 1
    )
      last++
    const room = barTo(last) - barFrom(pass) - at
    const ticks = Math.min(room, Math.max(step, snap(tickAt(key.end) - barFrom(pass) - at)))
    if (ticks <= 0) continue
    notes.push({ pass, pitch: key.pitch, vel: Math.round(key.vel * 20) / 20, at, ticks })
  }

  const written = (pass: number) => `${bars[pass]!.section.id}:${bars[pass]!.bar}`
  /** the last pass that played into each written bar: its notes are the ones kept */
  const kept = new Map(notes.map((n) => [written(n.pass), n.pass]))
  const sections = new Map<string, object[]>()
  for (const { pass, ...note } of notes) {
    if (kept.get(written(pass)) !== pass) continue
    const { section, bar } = bars[pass]!
    if (!sections.has(section.id)) sections.set(section.id, [])
    sections.get(section.id)!.push({ bar, ...note })
  }

  let skipped = 0
  const ops = [...sections].flatMap(([section, all]) => {
    const op = (notes: object[]) => ({ op: 'addNotesAt', section, track, voice, notes })
    /** without the notes a tuplet refuses, found by halves */
    const fitting = (notes: object[]): object[] => {
      if (!('failure' in applyMusicOps(doc, [op(notes)]))) return notes
      if (notes.length === 1) {
        skipped++
        return []
      }
      const half = notes.length >> 1
      return [...fitting(notes.slice(0, half)), ...fitting(notes.slice(half))]
    }
    const parts = Array.from({ length: Math.ceil(all.length / OP_NOTES) }, (_, i) =>
      fitting(all.slice(i * OP_NOTES, (i + 1) * OP_NOTES)),
    )
    return parts.filter((notes) => notes.length).map(op)
  })
  return { ops, skipped }
}
