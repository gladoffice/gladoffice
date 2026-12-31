// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a transcription into a score (docs/spec/music/hum.md › Insert): the metronome a
 * take is sung to at a bar, and the ops that write its bars into a notes track from that
 * bar, adding bars at the section's end when the melody is longer. One batch, so one undo
 * step in the editor.
 */
import { sectionTempo, STEP_BEATS } from '../arrange'
import { EPS } from '../arrange-pedal'
import { MAX_BARS } from '../file'
import { playedBpm } from '../preset-compat'
import {
  barTicks,
  durationTicks,
  rests,
  sectionContexts,
  TICKS_PER_WHOLE,
  type MusicDoc,
  type NoteEvent,
  type Section,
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
 * The BPM playback plays at a bar's beat 1, as arrange.ts's `tempoMap` builds it: a change at
 * beat 1, or the first step of a ramp (its tempo at the middle of the step), or the bar's tempo.
 */
function barStartBpm(doc: MusicDoc, section: Section, bar: number): number {
  const first = sectionTempo(doc, section)[bar - 1]?.[0]
  if (!first) return playedBpm(doc.global.bpm)
  const { beat, until, from, to } = first
  if (Math.abs(from - to) < EPS) return from
  const length = until - beat
  return from + ((to - from) * Math.min(length, 0.5 * STEP_BEATS)) / length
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
  const bpm = found ? barStartBpm(doc, found, bar) : playedBpm(doc.global.bpm)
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
  // the rests after the last note are the take's padding, not the melody
  const events = bars.flat()
  while (events.length && events[events.length - 1]!.pitch === null) events.pop()
  if (!section || !events.length) return []
  const contexts = sectionContexts(doc, section)
  // the length of bar `b` (1-based): the score's, then, past the section's end, whole
  // bars of the last bar's meter, as they are added
  const unit = barTicks(contexts[contexts.length - 1]!.timeSig)
  const length = (b: number) => (b <= contexts.length ? contexts[b - 1]!.ticks : unit)
  // silence before the first note: the whole bars of it are left as they are (added ones
  // too), and the paste starts at beat 1 of the bar the first note falls in
  let start = target.bar
  let silence = 0
  while (events[0]?.pitch === null && !events[0].grace)
    silence += durationTicks(events.shift()!.dur)
  while (silence >= length(start)) silence -= length(start++)
  // after a bar off the 64th grid (a 100-tick pickup) no rest holds what is left: the
  // nearest 64th, so the melody moves less than half of one and its bar stays full
  const grid = TICKS_PER_WHOLE / 64
  events.unshift(...rests(Math.round(silence / grid) * grid))
  // the melody's length, then rests to the end of the bar it ends in (the bars from the
  // start may be shorter or longer than the take's): nothing past that bar is touched
  const melody = events.reduce((sum, e) => sum + durationTicks(e.dur), 0)
  let held = 0
  let next = start
  while (held < melody) held += length(next++)
  events.push(...rests(held - melody))
  const added = Math.max(0, next - 1 - contexts.length)
  const more = Math.max(0, Math.min(added, MAX_BARS - section.bars.length))
  return [
    ...Array.from({ length: more }, () => ({ op: 'addBar', section: target.section })),
    {
      op: 'paste',
      section: target.section,
      bar: start,
      track: target.track,
      note: 1,
      clip: { format: CLIP_FORMAT, version: CLIP_VERSION, kind: 'notes', events },
    },
    {
      op: 'respellNotes',
      section: target.section,
      bar: start,
      toBar: Math.min(next - 1, section.bars.length + more),
      track: target.track,
      voice: 1,
    },
  ]
}
