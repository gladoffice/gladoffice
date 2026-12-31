// SPDX-License-Identifier: Apache-2.0
/**
 * What the MusicXML export takes of the notes' and the tablature's code. Music copies as MusicXML, so
 * its first open holds the export; the readers beside it load with the first import (quality.md,
 * First-open time).
 */
import { durationFor, fillTicks, type NoteEvent } from '../model'
import type { TrackTab } from '../tab'

export const TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
export const STEP_PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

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
