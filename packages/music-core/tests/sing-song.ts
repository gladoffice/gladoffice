// SPDX-License-Identifier: Apache-2.0
import { durationTicks, splitLyrics, type MusicDoc, type NoteEvent } from '../src'
import { sample } from './helpers'

const PITCHES: Record<string, number> = { C: 48, D: 50, E: 52, F: 53, G: 55, A: 57, B: 59 }

/**
 * A song for the robot singer: bars of quarter notes in 4/4 at 120 ("C D z E | F…", z is a
 * rest), its words one a note as the lyrics field takes them.
 */
export function song(notes: string, words = '', lang = 'en', verse2?: string): MusicDoc {
  const doc = sample()
  const track = { ...doc.tracks[0]!, instrument: { preset: 'singer' as const, params: {} } }
  const bars = notes.split('|').map((bar) => {
    const events = bar
      .trim()
      .split(/\s+/)
      .map((n): NoteEvent => ({ pitch: PITCHES[n] ?? null, dur: { base: 4 } }))
    const quarters = events.reduce((sum, e) => sum + durationTicks(e.dur), 0) / 48
    for (let i = quarters; i < 4; i++) events.push({ pitch: null, dur: { base: 4 } })
    return { notes: { [track.id]: events } }
  })
  const sung = bars.flatMap((b) => b.notes[track.id]!).filter((e) => e.pitch !== null)
  ;[words, verse2 ?? ''].forEach((text, v) =>
    splitLyrics(text).forEach((step, i) => {
      if ('hold' in step || !sung[i]) return
      const lyric = { ...step, version: 'words', ...(v ? { verse: v + 1 } : {}) }
      sung[i]!.lyric = [...(sung[i]!.lyric ?? []), lyric]
    }),
  )
  return {
    ...doc,
    global: { ...doc.global, bpm: 120, timeSig: [4, 4] },
    sections: [{ id: 'a', name: 'A', bars }],
    form: ['a'],
    tracks: [track],
    ...(words ? { lyrics: { default: 'words', versions: { words: { lang } } } } : {}),
  } as MusicDoc
}
