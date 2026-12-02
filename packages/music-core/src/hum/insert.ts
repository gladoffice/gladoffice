// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a transcription into a score (docs/spec/music/hum.md › Insert): the metronome a
 * take is sung to at a bar, and the ops that write its bars into a notes track from that
 * bar, adding bars at the section's end when the melody is longer. One batch, so one undo
 * step in the editor.
 */
import { sectionTempo } from '../arrange'
import { MAX_BARS } from '../file'
import { playedBpm } from '../preset-compat'
import {
  barTicks,
  durationTicks,
  sectionContexts,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
} from '../model'
import { CLIP_FORMAT, CLIP_VERSION } from '../clipboard'

export interface HumTarget {
  section: string
  /** 1-based bar of the section where the melody's first bar goes */
  bar: number
  track: string
}

/** Why a take cannot be written at `target`, before any audio is heard; undefined when it can. */
export function humTargetError(doc: MusicDoc, target: HumTarget): string | undefined {
  const section = doc.sections.find((s) => s.id === target.section)
  if (!section) return `There is no section "${target.section}".`
  if (target.bar < 1 || target.bar > section.bars.length)
    return `Section "${target.section}" has no bar ${target.bar}; it has ${section.bars.length}.`
  if (!doc.tracks.some((t) => t.id === target.track && t.kind === 'notes'))
    return `"${target.track}" is not a notes track of this score.`
  return undefined
}

/**
 * The tempo, time signature and key in force at a bar's beat 1, as the score plays: a
 * tempo change earlier in a bar, a finished ramp and an out-of-range tempo count as playback
 * counts them (a ramp in progress counts in at its tempo there).
 */
export function humSetting(
  doc: MusicDoc,
  { section, bar }: Pick<HumTarget, 'section' | 'bar'>,
): { bpm: number; timeSig: TimeSig; key: string } {
  const found = doc.sections.find((s) => s.id === section)
  const tempo = found ? sectionTempo(doc, found)[bar - 1] : undefined
  const atStart = tempo?.[2]?.find((change) => change.beat === 0)?.bpm
  const bpm = atStart ?? tempo?.[0] ?? playedBpm(doc.global.bpm)
  const context = found ? sectionContexts(doc, found)[bar - 1] : undefined
  return {
    bpm,
    timeSig: context?.timeSig ?? doc.global.timeSig,
    key: context?.key ?? doc.global.key,
  }
}

/**
 * The ops that write `bars` from the target bar on, over what the track had there. The
 * score's bars from there may be shorter (a later meter change, a short last bar): bars are
 * added at the section's end until they hold every note.
 */
export function humInsertOps(doc: MusicDoc, bars: NoteEvent[][], target: HumTarget): object[] {
  const section = doc.sections.find((s) => s.id === target.section)
  // trailing bars of rests add nothing
  let used = bars.length
  while (used > 0 && bars[used - 1]!.every((e) => e.pitch === null)) used--
  if (!section || !used) return []
  const events = bars.slice(0, used).flat()
  // the length the melody needs, less what the score's bars from the target hold
  let left = events.reduce((sum, e) => sum + durationTicks(e.dur), 0)
  const contexts = sectionContexts(doc, section)
  for (const context of contexts.slice(target.bar - 1)) left -= context.ticks
  // an added bar is a whole bar of the last bar's meter
  const added = left > 0 ? Math.ceil(left / barTicks(contexts[contexts.length - 1]!.timeSig)) : 0
  const more = Math.max(0, Math.min(added, MAX_BARS - section.bars.length))
  return [
    ...Array.from({ length: more }, () => ({ op: 'addBar', section: target.section })),
    {
      op: 'paste',
      section: target.section,
      bar: target.bar,
      track: target.track,
      note: 1,
      clip: { format: CLIP_FORMAT, version: CLIP_VERSION, kind: 'notes', events },
    },
  ]
}
