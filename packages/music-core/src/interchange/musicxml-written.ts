// SPDX-License-Identifier: Apache-2.0
/**
 * What the MusicXML export shares with the readers. Music copies as MusicXML, so
 * its first open holds the export; the readers beside it load with the first import (quality.md,
 * First-open time).
 */
import { durationFor, DYNAMIC_LEVELS, fillTicks, type NoteEvent } from '../model'
import type { TrackTab } from '../tab'

export const TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
export const STEP_PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/**
 * The mark our export starts each part with: its voice numbers are the track's own, and a
 * rit. or accel. written with the tempo playing is only shown (interchange.md, MusicXML).
 */
export const OUR_PART = 'gladoffice:export'

export const MAJOR_KEYS = [
  'Cb',
  'Gb',
  'Db',
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
]
export const MINOR_KEYS = [
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
  'G#',
  'D#',
  'A#',
]

/** Nominal velocities of the levels, as score programs write `<sound dynamics>` (× 0.9). */
export const NOMINAL: [string, number][] = [
  ['pppp', 8],
  ['ppp', 16],
  ['pp', 33],
  ['p', 49],
  ['mp', 64],
  ['mf', 80],
  ['f', 96],
  ['ff', 112],
  ['fff', 126],
  ['ffff', 127],
]
export const NOMINAL_LEVELS = NOMINAL.map(([name, v]) => [v, DYNAMIC_LEVELS[name as 'p']] as const)

/** The `<sound dynamics>` that reads back as `level` (export). */
export function soundDynamics(level: number): number {
  let [x0, y0] = [0, 0]
  for (const [x1, y1] of NOMINAL_LEVELS) {
    if (level <= y1) return +((x0 + ((x1 - x0) * (level - y0)) / (y1 - y0)) / 0.9).toFixed(4)
    ;[x0, y0] = [x1, y1]
  }
  return +(x0 / 0.9).toFixed(4)
}

/** Split an exact duration into written tied fragments; rests have no ties. */
export function fragments(event: NoteEvent, ticks: number): NoteEvent[] {
  const durations = durationFor(ticks) ? [durationFor(ticks)!] : fillTicks(ticks)
  return durations.map((dur, i) => {
    const e: NoteEvent = { ...event, dur }
    if (i) {
      delete e.art
      delete e.dyn
      delete e.hairpin
      delete e.hairpinText
      delete e.pedal
      delete e.tuplet
      delete e.orn
      delete e.tech
      delete e.ottava
      delete e.words
      delete e.rehearsal
      delete e.lyric
      delete e.extra
      if (e.slur?.start) {
        // the slur starts on the first fragment and ends on the last
        e.slur = e.slur.end ? { end: e.slur.end } : undefined
        if (!e.slur) delete e.slur
      }
    }
    if (i < durations.length - 1 && e.slur?.end && durations.length > 1) {
      e.slur = e.slur.start ? { start: e.slur.start } : undefined
      if (!e.slur) delete e.slur
    }
    if (event.pitch !== null && i < durations.length - 1) e.tie = true
    return e
  })
}

const tuningXml = (pitch: number, line: number): string => {
  // sharps only: C C# D …
  const names = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B']
  const step = names[pitch % 12]!
  const alter = STEP_PITCH[step] === pitch % 12 ? '' : '<tuning-alter>1</tuning-alter>'
  return `<staff-tuning line="${line}"><tuning-step>${step}</tuning-step>${alter}<tuning-octave>${Math.floor(pitch / 12) - 1}</tuning-octave></staff-tuning>`
}

/** The `<clef>` and `<staff-details>` of the second staff an exported tablature is. */
export const tabStaffXml = (tab: TrackTab): { clef: string; details: string } => ({
  clef: '<clef number="2"><sign>TAB</sign><line>5</line></clef>',
  details: `<staff-details number="2"><staff-lines>${tab.strings.length}</staff-lines>${tab.strings
    .map((pitch, i) => tuningXml(pitch, tab.strings.length - i))
    .reverse()
    .join('')}${tab.capo ? `<capo>${tab.capo}</capo>` : ''}</staff-details>`,
})
