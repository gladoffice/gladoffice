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

/** Every voice's events in time order (voice order at one start), graces included. */
export const timeOrder = (events: StaffEvent[]) =>
  staffVoices(events)
    .flatMap((voice) => timeStaff(events, voice).map((t) => ({ ...t, voice })))
    .sort((a, b) => a.start - b.start || a.voice - b.voice)

/** The slurs still open after one event: its ends are taken before its starts. */
export function slurStep(open: number[], e: StaffEvent): number[] {
  if (!e.slur) return open
  const ends = e.slur.end ?? [],
    starts = e.slur.start ?? []
  // A number started again while open restarts there.
  return [...open.filter((n) => !ends.includes(n) && !starts.includes(n)), ...starts]
}

/** Drawn octave shift of each ottava line: notes under 8va are written an octave lower. */
export const OTTAVA_SHIFT = { '8va': -12, '15ma': -24, '8vb': 12, '15mb': 24 } as const
export type OttavaLine = keyof typeof OTTAVA_SHIFT

/** The ottava line over each event of one bar of a staff, and the line running on after it. */
export function ottavaBar(events: StaffEvent[], current?: OttavaLine) {
  const at = new Map<StaffEvent, OttavaLine>()
  for (const { event: e } of timeOrder(events)) {
    if (e.ottava) current = e.ottava === 'end' ? undefined : e.ottava
    if (current) at.set(e, current)
  }
  return { at, out: current }
}

export const hasTrillLine = (e: StaffEvent) => e.orn?.type === 'trill' && !!e.orn.line

/** Whether a trill's wavy line runs on past the voice's last note of the bar (over a tie). */
export function trillOut(events: StaffEvent[], voice: VoiceNo, incoming: boolean): boolean {
  let active = incoming
  let tied = true
  for (const { event: e } of timeStaff(events, voice)) {
    if (e.grace) continue
    active = hasTrillLine(e) || (active && tied)
    tied = !!e.tie
  }
  return active && tied
}
