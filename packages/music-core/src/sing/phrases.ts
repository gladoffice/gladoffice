// SPDX-License-Identifier: Apache-2.0
/**
 * A singing track's events as phrases, each rendered in one piece
 * (docs/spec/music/singer.md, From the score to phrases).
 */
import { secondsAt, type ArrangedEvent, type Arrangement } from '../arrange'
import type { MusicDoc, Track } from '../model'
import { phoneSeconds, type Syllable } from './phones'
import type { Sung } from './verse'
import { readWords, sungLanguage } from './words'

/** Times in seconds from the phrase's first sample. */
export interface PhraseNote {
  at: number
  end: number
  midi: number
  vel: number
  /** an accent falls from `vel` to `vel × recover` */
  recover?: number
  /** absent: the syllable before goes on */
  syllable?: Syllable
}

export interface PlacedPhrase {
  /** seconds in the piece of the first sample: the first note's start less its consonants */
  start: number
  /** seconds in the piece of the first note */
  first: number
  /** the timeline bar of its first note */
  bar: number
  notes: PhraseNote[]
}

/** a longer gap ends a phrase */
const GAP_SECONDS = 0.06
/** a phrase this long ends before the next word */
const LONG_SECONDS = 8
const EPS = 1e-6

interface LineNote {
  start: number
  end: number
  pitch: number
  event: ArrangedEvent
  sung: Sung
  syllable?: Syllable
}

const LA: Syllable = { on: ['L'], held: 'A', off: [] }
const held = (syllable: Syllable | undefined): Syllable => ({
  on: [],
  held: syllable?.held ?? 'A',
  off: [],
})

/** The events as single voices: notes that sound together go to different lines, the highest first. */
function lines(events: ArrangedEvent[]): LineNote[][] {
  const key = (e: ArrangedEvent) => Math.round(e.start / EPS)
  const words = new Map<number, Sung>()
  for (const e of events) if (e.sung?.text && !words.has(key(e))) words.set(key(e), e.sung)
  const notes = events
    .flatMap((event) =>
      event.pitches.map((pitch): LineNote => ({
        start: event.start,
        end: event.start + event.dur - (event.held ?? 0),
        pitch,
        event,
        sung: event.sung?.text ? event.sung : (words.get(key(event)) ?? event.sung ?? {}),
      })),
    )
    .sort((a, b) => a.start - b.start || b.pitch - a.pitch)
  const out: LineNote[][] = []
  for (const note of notes) {
    const line = out.find((l) => l.at(-1)!.end <= note.start + EPS)
    if (line) line.push(note)
    else out.push([note])
  }
  return out
}

/** Reads a line's words; the first of the grace notes before a note takes its syllable. */
function read(line: LineNote[], lang: string): void {
  for (let i = line.length - 2; i >= 0; i--) {
    const [note, main] = [line[i]!, line[i + 1]!]
    // grace notes that end a bar belong to the note before them
    if (!note.sung.grace || note.sung.text || note.event.bar !== main.event.bar) continue
    if (!main.sung.text) continue
    note.sung = main.sung
    main.sung = {}
  }
  const sung = line.filter((n): n is LineNote & { sung: { text: string } } => !!n.sung.text)
  const syllables = readWords(
    sung.map((n) => n.sung),
    lang,
  )
  sung.forEach((note, i) => (note.syllable = syllables[i] ?? LA))
}

/** The phrases of `track`, in the order of its lines. */
export function sungPhrases(
  doc: MusicDoc,
  arrangement: Arrangement,
  track: Pick<Track, 'id'>,
  events: ArrangedEvent[],
): PlacedPhrase[] {
  const { bars } = arrangement
  const at = (beat: number) => secondsAt(arrangement, beat)
  /** the renderer mixes a phrase as one piece: a section with a mix or a cut of its own ends it */
  const apart = (a: number, b: number) =>
    (bars[a]!.section !== bars[b]!.section || bars[a]!.pass !== bars[b]!.pass) &&
    [bars[a]!, bars[b]!].some(({ section }) => section.cutTails || section.mix?.[track.id])

  const out: PlacedPhrase[] = []
  const place = (notes: LineNote[]) => {
    const first = at(notes[0]!.start)
    const on = phoneSeconds(notes[0]!.syllable!.on).reduce((sum, d) => sum + d, 0)
    const start = first - Math.min(on, first)
    // rounded, so a phrase played again is the same phrase to the renderer's cache
    const from = (beat: number) => Math.round((at(beat) - start) * 1e5) / 1e5
    out.push({
      start,
      first,
      bar: notes[0]!.event.bar,
      notes: notes.map(({ start: s, end, pitch, event, syllable }) => ({
        at: from(s),
        end: from(end),
        midi: pitch,
        vel: event.vel,
        ...(event.recover !== undefined && event.recover !== 1 ? { recover: event.recover } : {}),
        ...(syllable ? { syllable } : {}),
      })),
    })
  }

  const lang = sungLanguage(doc)
  for (const line of lines(events)) {
    read(line, lang)
    let last: LineNote | undefined
    let phrase: LineNote[] = []
    const finish = () => {
      if (!phrase.length) return
      const goesOn = last?.sung.extend
      const wordless = !phrase.some((n) => n.syllable) && !goesOn
      phrase.forEach((n, i) => {
        if (wordless && (i === 0 || n.event.from === undefined)) n.syllable = LA
        else if (i === 0) n.syllable ??= held(last?.syllable)
      })
      last = phrase.filter((n) => n.sung.text).at(-1) ?? last
      place(phrase)
      phrase = []
    }
    line.forEach((note) => {
      const before = phrase.at(-1)
      if (before) {
        const { text, syllabic } = note.sung
        const newWord = text
          ? syllabic !== 'middle' && syllabic !== 'end'
          : !phrase.some((n) => n.syllable) && note.event.from === undefined
        if (
          at(note.start) - at(before.end) > GAP_SECONDS ||
          apart(before.event.bar, note.event.bar) ||
          (newWord && at(note.start) - at(phrase[0]!.start) >= LONG_SECONDS)
        )
          finish()
      }
      phrase.push(note)
    })
    finish()
  }
  return out
}
