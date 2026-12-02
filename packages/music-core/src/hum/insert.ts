// SPDX-License-Identifier: Apache-2.0
/**
 * Writing a transcription into a score (docs/spec/music/hum.md › Insert): the metronome a
 * take is sung to at a bar, and the ops that write its bars into a notes track from that
 * bar, adding bars at the section's end when the melody is longer. One batch, so one undo
 * step in the editor.
 */
import { MAX_BARS } from '../file'
import { sectionContexts, type MusicDoc, type NoteEvent, type TimeSig } from '../model'
import { CLIP_FORMAT, CLIP_VERSION } from '../clipboard'

export interface HumTarget {
  section: string
  /** 1-based bar of the section where the melody's first bar goes */
  bar: number
  track: string
}

/** The tempo, time signature and key in force at a bar (a tempo ramp counts from its start). */
export function humSetting(
  doc: MusicDoc,
  { section, bar }: Pick<HumTarget, 'section' | 'bar'>,
): { bpm: number; timeSig: TimeSig; key: string } {
  const found = doc.sections.find((s) => s.id === section)
  if (!found) return { bpm: doc.global.bpm, timeSig: doc.global.timeSig, key: doc.global.key }
  let bpm = doc.global.bpm
  for (const b of found.bars.slice(0, bar)) if (b.tempo) bpm = b.tempo
  const context = sectionContexts(doc, found)[bar - 1]
  return {
    bpm,
    timeSig: context?.timeSig ?? doc.global.timeSig,
    key: context?.key ?? doc.global.key,
  }
}

/** The ops that write `bars` from the target bar on, over what the track had there. */
export function humInsertOps(doc: MusicDoc, bars: NoteEvent[][], target: HumTarget): object[] {
  const section = doc.sections.find((s) => s.id === target.section)
  // trailing bars of rests add nothing
  let used = bars.length
  while (used > 0 && bars[used - 1]!.every((e) => e.pitch === null)) used--
  if (!section || !used) return []
  const room = section.bars.length - (target.bar - 1)
  const more = Math.max(0, Math.min(used - room, MAX_BARS - section.bars.length))
  const events = bars.slice(0, used).flat()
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
