// SPDX-License-Identifier: Apache-2.0
/** Staff notation shared by the melody and expanded full score. Free of VexFlow. */
import { eventPitches, timeVoice, type NoteEvent, type VoiceNo } from '@gladoffice/music-core'

export interface StaffEvent extends Omit<NoteEvent, 'pitch' | 'chord' | 'vel'> {
  /** MIDI pitches, ascending; null is a rest */
  pitches: number[] | null
  /** percussion: VexFlow keys of the strokes ("f/4", "g/5/x2") */
  perc?: string[]
}
export type Clef = 'treble' | 'bass' | 'percussion'

export const fromNote = ({ pitch, chord, vel: _vel, ...marks }: NoteEvent): StaffEvent => ({
  ...marks,
  pitches: pitch === null ? null : eventPitches({ pitch, chord, ...marks }).sort((a, b) => a - b),
})
export const isRest = (e: StaffEvent) => e.pitches === null && !e.perc?.length
export const staffVoices = (events: StaffEvent[]): VoiceNo[] =>
  ([1, 2, 3, 4] as const).filter((v) => events.some((e) => (e.voice ?? 1) === v))

/** Placement and indices inside one voice, using the format core's tuplet/grace rules. */
export function timeStaff(events: StaffEvent[], voice: VoiceNo = 1) {
  const own = events.filter((e) => (e.voice ?? 1) === voice)
  return timeVoice(own.map((e) => ({ ...e, pitch: e.pitches?.[0] ?? null }))).map((t) => ({
    ...t,
    event: own[t.index]!,
  }))
}
