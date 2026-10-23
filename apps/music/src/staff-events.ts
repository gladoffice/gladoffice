// SPDX-License-Identifier: Apache-2.0
/**
 * What a staff draws (docs/spec/music.md, Editor and Full score): a rest, a note or a
 * chord of one duration, or drum strokes at their kit positions. Free of VexFlow, so the
 * layouts and their tests run anywhere.
 */
import type { Duration, NoteEvent } from '@gladoffice/music-core'

export interface StaffEvent {
  /** MIDI pitches, ascending; null is a rest */
  pitches: number[] | null
  dur: Duration
  /** tied to the next event on the staff */
  tie?: true
  /** percussion: VexFlow keys of the strokes ("f/4", "g/5/x2"); set only on a drum staff */
  perc?: string[]
}

export type Clef = 'treble' | 'bass' | 'percussion'

export const fromNote = (e: NoteEvent): StaffEvent => ({
  pitches: e.pitch === null ? null : [e.pitch],
  dur: e.dur,
  ...(e.tie ? { tie: true as const } : {}),
})

export const isRest = (e: StaffEvent) => e.pitches === null && !e.perc?.length
