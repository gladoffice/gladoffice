// SPDX-License-Identifier: Apache-2.0
// Chromatic notes named from their context (docs/spec/music/format-ops.md, Respelling): for
// notes that arrived as bare numbers, or on request. Opening, drawing and saving never respell.
import {
  eventPitches,
  sectionContexts,
  tiedPitches,
  timeVoice,
  voiceEvents,
  voicesIn,
  type MusicDoc,
  type NoteEvent,
  type Section,
} from './model'
import { nameEvent } from './ops/helpers'
import { chordNotes, parseKey, parsePitchName, pitchName, type KeyInfo } from './theory'

const chroma = (pitch: number) => ((pitch % 12) + 12) % 12
const chromaOf = (name: string) => chroma(parsePitchName(`${name}4`)!)
const LETTERS = 'CDEFGAB'
/** The letters above a keynote of the twelve semitones from it: C D♭ D E♭ E F F♯ G A♭ A B♭ B. */
const STEPS = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6]
/** Notes heard before and after a note that say what it is called, and what a semitone step of
 * its own voice weighs against them: the best of those tried on the library's scores. */
const BEFORE = 10
const AFTER = 20
const STEP_WEIGHT = 0.2

/** A pitch as it sounds in the section, and what its name can be. */
interface Heard {
  at: number
  pitch: number
  /** its name where the key has one, without the octave */
  own?: string
  /** else the scale note below raised and the one above lowered, never a double accidental */
  raised?: string
  lowered?: string
  /** the note names of the chord symbol sounding there */
  chord: string[]
  /** semitone steps of its voice that ask for the raised (+) or the lowered (−) name */
  step: number
}

/** Up to its next note or down from the one before: raised, D C♯ G; the other way round lowered. */
function stepVote(pitch: number, before: number[], after: number[]): number {
  const to = Number(after.includes(pitch + 1)) - Number(after.includes(pitch - 1))
  return to || Number(before.includes(pitch + 1)) - Number(before.includes(pitch - 1))
}

function heard(key: KeyInfo, pitch: number): Pick<Heard, 'own' | 'raised' | 'lowered'> {
  const degree = (at: number) => key.scale.find((name) => chromaOf(name) === chroma(at))
  const own = degree(pitch)
  if (own) return { own }
  const below = degree(pitch - 1)
  const above = degree(pitch + 1)
  const raised = below && (below.endsWith('b') ? below.slice(0, -1) : `${below}#`)
  const lowered = above && (above.endsWith('#') ? above.slice(0, -1) : `${above}b`)
  // a minor key's raised sixth and seventh are its own
  const minor = key.mode === 'minor' && !!below && key.scale.indexOf(below) >= 5
  if (minor || !raised || !lowered || raised.length > 2 || lowered.length > 2)
    return { own: pitchName(pitch, key).replace(/-?\d+$/, '') }
  return { raised, lowered }
}

/**
 * The name of a note outside the key: the chord symbol's; else the letter most of the notes
 * around it would give it if each were the keynote (the idea of Meredith's ps13), its own
 * voice's step weighed in.
 */
function nameOf(note: Heard, around: Heard[]): string {
  if (note.own) return note.own
  const inChord = note.chord.find((n) => n.length < 3 && chromaOf(n) === chroma(note.pitch))
  if (inChord) return inChord
  let up = 0
  let down = 0
  for (const { own } of around) {
    if (!own) continue
    const letter =
      LETTERS[(LETTERS.indexOf(own[0]!) + STEPS[chroma(note.pitch - chromaOf(own))]!) % 7]
    if (letter === note.raised![0]) up++
    else if (letter === note.lowered![0]) down++
  }
  const sum = (up - down) / (up + down || 1) + STEP_WEIGHT * note.step
  return sum >= 0 ? note.raised! : note.lowered!
}

/** "C#" for a pitch: "C#4"; the octave whose name is that pitch. */
function withOctave(name: string, pitch: number): string | undefined {
  const near = Math.floor(pitch / 12) - 1
  const octave = [near, near - 1, near + 1].find((o) => parsePitchName(`${name}${o}`) === pitch)
  return octave === undefined ? undefined : `${name}${octave}`
}

/**
 * Names the chromatic notes of bars `from` to `to` of some tracks from their context, or with
 * `byKey` as the key does, in place of the names they had; the notes of all of `tracks` are
 * the context. Returns how many events changed.
 */
export function respell(
  doc: MusicDoc,
  section: Section,
  tracks: string[],
  {
    from = 1,
    to = section.bars.length,
    byKey = false,
    only = () => true,
  }: {
    from?: number
    to?: number
    byKey?: boolean
    only?: (track: string, voice: number) => boolean
  } = {},
): number {
  const all: Heard[] = []
  const events: { event: NoteEvent; before?: NoteEvent; key: KeyInfo; notes: Heard[] }[] = []
  const contexts = sectionContexts(doc, section).map((context) => ({
    ...context,
    info: parseKey(context.key) ?? parseKey('C major')!,
  }))
  for (const track of tracks)
    for (const voice of voicesIn(section.bars.flatMap((bar) => bar.notes[track] ?? []))) {
      let start = 0
      let chord: string[] = []
      const line = section.bars.flatMap((bar, i) => {
        const { info: key, timeSig, ticks } = contexts[i]!
        const chords = (bar.chords ?? []).map((c) => ({
          at: ((c.beat - 1) * 192) / timeSig[1],
          notes: chordNotes(c.symbol),
        }))
        const placed = timeVoice(voiceEvents(bar.notes[track] ?? [], voice)).map((e) => ({
          event: e.event,
          at: start + e.start,
          bar: i + 1,
          key,
          chord: chords.filter((c) => c.at <= e.start + 1e-6).at(-1)?.notes ?? chord,
        }))
        chord = chords.at(-1)?.notes ?? chord
        start += ticks
        return placed
      })
      line.forEach(({ event, at, bar, key, chord }, i) => {
        if (event.pitch === null) return
        const before = line[i - 1]?.event
        const after = line[i + 1]?.event
        const near = [before, after].map((e) => (e && e.pitch !== null ? eventPitches(e) : []))
        const notes = eventPitches(event).map((pitch) => ({
          at,
          pitch,
          chord,
          step: stepVote(pitch, near[0]!, near[1]!),
          ...heard(key, pitch),
        }))
        all.push(...notes)
        if (bar >= from && bar <= to && only(track, voice))
          events.push({ event, key, notes, ...(before ? { before } : {}) })
      })
    }
  all.sort((a, b) => a.at - b.at || a.pitch - b.pitch)
  const place = new Map(all.map((note, i) => [note, i]))
  let changed = 0
  for (const { event, before, key, notes } of events) {
    const old = JSON.stringify(event.spelled)
    const tied = before ? tiedPitches(before) : []
    const given = notes.map((note) => {
      // a tied note keeps the name it began with
      if (tied.includes(note.pitch)) return pitchName(note.pitch, key, before!.spelled)
      const i = place.get(note)!
      const around = all.slice(Math.max(0, i - BEFORE), i + AFTER)
      return withOctave(nameOf(note, around), note.pitch)
    })
    delete event.spelled
    nameEvent(event, key, byKey ? [] : given)
    if (JSON.stringify(event.spelled) !== old) changed++
  }
  return changed
}
