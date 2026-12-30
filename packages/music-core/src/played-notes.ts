// SPDX-License-Identifier: Apache-2.0
import {
  eventPitches,
  sectionContexts,
  tiedPitches,
  timeVoice,
  voiceEvents,
  voicesIn,
  type MusicDoc,
  type Section,
  type VoiceNo,
} from './model'

/** Tied events of one voice sound as a single note. */
export interface PlayedNote {
  pitch: number
  /** Section ticks, possibly fractional in a tuplet. */
  start: number
  ticks: number
  vel: number
  voice: VoiceNo
  /** One-based addresses, including grace notes in the event count. */
  events: { bar: number; note: number }[]
}

export function playedNotes(
  doc: MusicDoc,
  section: Section,
  trackId: string,
  voice?: VoiceNo,
): PlayedNote[] {
  const out: PlayedNote[] = []
  let pending = new Map<VoiceNo, Map<number, PlayedNote>>()
  let offset = 0
  sectionContexts(doc, section).forEach(({ ticks }, b) => {
    const events = section.bars[b]!.notes[trackId] ?? []
    const previous = pending
    pending = new Map()
    for (const v of voice ? [voice] : voicesIn(events)) {
      let ties = previous.get(v)
      for (const { event, index, start, ticks } of timeVoice(voiceEvents(events, v))) {
        if (event.grace) continue
        const next = new Map<number, PlayedNote>()
        const tied = tiedPitches(event)
        eventPitches(event).forEach((pitch, i) => {
          let note = ties?.get(pitch)
          if (!note) {
            const vel = event.chordVel?.[i - 1] ?? event.vel ?? 1
            note = { pitch, voice: v, vel, start: offset + start, ticks: 0, events: [] }
            out.push(note)
          }
          note.ticks += ticks
          note.events.push({ bar: b + 1, note: index + 1 })
          if (tied.includes(pitch)) next.set(pitch, note)
        })
        ties = next
        pending.set(v, next)
      }
    }
    offset += ticks
  })
  return out
}
