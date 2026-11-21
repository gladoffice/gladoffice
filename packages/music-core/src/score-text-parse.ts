// SPDX-License-Identifier: Apache-2.0
/**
 * The compact score text read back (docs/spec/music/format-ops.md, `set_bar_notes`): the
 * inverse of the bar printer in score-text.ts. `C5+E5/4.~ dyn=p v2` is an event; `|`
 * starts the next bar. Pure, no DOM.
 */
import {
  ARTICULATIONS,
  DYNAMICS,
  ORNAMENTS,
  OTTAVAS,
  ornamentNeeds,
  validDuration,
  type Articulation,
  type Duration,
  type DurationBase,
  type Dynamic,
  type NoteEvent,
  type OrnamentType,
  type Ottava,
  type Syllabic,
} from './model'
import { parsePitchName } from './theory'

/** A fault in the text: the bar (1-based in the text), the note in it, what was expected and given. */
export class BarTextError extends Error {
  constructor(
    readonly bar: number,
    readonly note: number | undefined,
    readonly expected: string,
    readonly got: string,
  ) {
    super(`bar ${bar}${note ? ` note ${note}` : ''}: expected ${expected}, got ${got}`)
  }
}

const NOTE_EXPECTED =
  'a note such as "F#5/4", "r/8" for a rest, "C4+E4/2" for a chord or "(D5)/8" for a grace note'
const MARK_EXPECTED =
  'a mark (v2, t3:2 unit=8, acciaccatura, appoggiatura, blend, dyn=, hairpin=, art=, pedal=, slur=, hairpinText=, trem=, orn=, tech=, ottava=, words=, rehearsal=, lyric=)'
const DURATION_EXPECTED =
  'a duration 1, 2, 4, 8, 16, 32 or 64 (whole = 1) with up to two dots, such as "4" or "8."'
const PITCH_EXPECTED =
  'a MIDI number 0-127 or a note name such as "F#5" or "Bb3", or "r" for a rest'

/** A pitch of the bar text: a MIDI number (as set_note and paste take) or a note name. */
const pitchOf = (text: string): number | undefined =>
  /^\d{1,3}$/.test(text) ? (Number(text) <= 127 ? Number(text) : undefined) : parsePitchName(text)

/** Words split on spaces, a JSON string ("…") kept whole with what is glued to it. */
const tokens = (text: string) => text.match(/(?:"(?:[^"\\]|\\.)*"|\S)+/g) ?? []

const isNote = (token: string) => token.includes('/') && !token.includes('=')

const quoted = (got: string) => JSON.stringify(got)

function oneOf<T extends string>(list: readonly T[], value: string): T | undefined {
  return (list as readonly string[]).includes(value) ? (value as T) : undefined
}

/** The value of a JSON string token, or undefined. */
function jsonString(text: string): string | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

interface LyricState {
  /** per voice and verse: whether the last syllable continues its word */
  open: Map<string, boolean>
}

/** One note token: its pitches, duration, tie and grace parentheses. */
function noteOf(
  token: string,
  fail: (expected: string, got: string) => never,
): NoteEvent & {
  graceMark?: boolean
} {
  const match = /^(\()?([^/()]+)(\))?\/([^~]*)(~)?$/.exec(token)
  if (!match || !match[1] !== !match[3]) fail(NOTE_EXPECTED, quoted(token))
  const [, open, pitches, , durText, tie] = match!
  const dur = /^(1|2|4|8|16|32|64)(\.{0,2})$/.exec(durText!)
  const duration: Duration | undefined = dur
    ? dur[2]
      ? { base: Number(dur[1]) as DurationBase, dots: dur[2].length as 1 | 2 }
      : { base: Number(dur[1]) as DurationBase }
    : undefined
  if (!duration || !validDuration(duration)) fail(DURATION_EXPECTED, quoted(durText!))
  let pitch: number | null = null
  const chord: number[] = []
  if (pitches !== 'r') {
    const midi = pitches!.split('+').map(pitchOf)
    if (midi.some((m) => m === undefined)) fail(PITCH_EXPECTED, quoted(token))
    pitch = midi[0]!
    chord.push(...(midi.slice(1) as number[]))
  }
  return {
    pitch,
    ...(chord.length ? { chord } : {}),
    dur: duration!,
    ...(tie ? { tie: true as const } : {}),
    ...(open ? { graceMark: true } : {}),
  }
}

/**
 * Applies one mark to `event`. Returns true when the mark also took the next token
 * (`unit=` after a tuplet's `t3:2`).
 */
function mark(
  event: NoteEvent,
  token: string,
  next: string | undefined,
  lyrics: LyricState,
  fail: (expected: string, got: string) => never,
): boolean {
  const voice = /^v([1-8])$/.exec(token)
  if (voice) {
    if (voice[1] !== '1') event.voice = Number(voice[1]) as NoteEvent['voice']
    return false
  }
  const tuplet = /^t(\d+):(\d+)$/.exec(token)
  if (tuplet) {
    const unit = /^unit=(1|2|4|8|16|32|64)$/.exec(next ?? '')
    if (!unit) fail('"unit=8" (the tuplet\'s note value) after it', quoted(next ?? ''))
    event.tuplet = {
      n: Number(tuplet[1]),
      m: Number(tuplet[2]),
      unit: Number(unit![1]) as DurationBase,
    }
    return true
  }
  if (token === 'acciaccatura' || token === 'appoggiatura') {
    event.grace = token
    return false
  }
  if (token === 'blend') {
    event.blend = true
    return false
  }
  const eq = token.indexOf('=')
  if (eq < 1) fail(MARK_EXPECTED, quoted(token))
  const key = token.slice(0, eq)
  const value = token.slice(eq + 1)
  const bad = (expected: string): never => fail(`${key}= ${expected}`, quoted(value))
  switch (key) {
    case 'dyn':
      event.dyn = oneOf<Dynamic>(DYNAMICS, value) ?? bad(`one of ${DYNAMICS.join(', ')}`)
      return false
    case 'hairpin':
      event.hairpin =
        oneOf(['cresc', 'dim', 'end'] as const, value) ?? bad('one of cresc, dim, end')
      return false
    case 'art':
      event.art = value
        .split(',')
        .map(
          (a) =>
            oneOf<Articulation>(ARTICULATIONS, a) ??
            bad(`a list of ${ARTICULATIONS.join(', ')} separated by commas`),
        )
      return false
    case 'pedal':
      event.pedal =
        oneOf(['down', 'up', 'change'] as const, value) ?? bad('one of down, up, change')
      return false
    case 'slur': {
      const slur = /^\((\d+)$|^(\d+)\)$/.exec(value)
      if (!slur) bad('"(1" (a slur starts) or "1)" (a slur ends)')
      const side = slur![1] ? 'start' : 'end'
      event.slur ??= {}
      ;(event.slur[side] ??= []).push(Number(slur![1] ?? slur![2]))
      return false
    }
    case 'hairpinText': {
      const dashes = value.endsWith('-')
      const text = jsonString(dashes ? value.slice(0, -1) : value)
      if (text === undefined) bad('a quoted text, with "-" after it for dashes')
      event.hairpinText = { text: text!, ...(dashes ? { dashes: true as const } : {}) }
      return false
    }
    case 'trem': {
      const [marks, ...flags] = value.split(',')
      if (!/^[1-4]$/.test(marks!) || flags.some((f) => f !== 'pair' && f !== 'unmeasured'))
        bad('1 to 4 strokes, then ",pair" or ",unmeasured"')
      event.trem = {
        marks: Number(marks) as 1 | 2 | 3 | 4,
        ...(flags.includes('pair') ? { pair: true as const } : {}),
        ...(flags.includes('unmeasured') ? { unmeasured: true as const } : {}),
      }
      return false
    }
    case 'orn': {
      const line = value.endsWith('~')
      const [type, ...aux] = (line ? value.slice(0, -1) : value).split(':')
      const kind = oneOf<OrnamentType>(ORNAMENTS, type!)
      const pitches = aux.map((name) => parsePitchName(name))
      if (!kind || aux.length > 2 || pitches.some((p) => p === undefined))
        bad(`an ornament (${ORNAMENTS.join(', ')}) with its auxiliary notes, such as "trill:D5"`)
      const needs = ornamentNeeds(kind!)
      const [upper, lower] =
        pitches.length === 2
          ? pitches
          : pitches.length === 1 && !needs.upper
            ? [undefined, pitches[0]]
            : [pitches[0], undefined]
      event.orn = {
        type: kind!,
        ...(upper !== undefined ? { upper } : {}),
        ...(lower !== undefined ? { lower } : {}),
        ...(line ? { line: true as const } : {}),
      }
      return false
    }
    case 'tech':
      event.tech = oneOf(['pizz', 'arco'] as const, value) ?? bad('pizz or arco')
      return false
    case 'ottava':
      event.ottava = oneOf<Ottava>(OTTAVAS, value) ?? bad(`one of ${OTTAVAS.join(', ')}`)
      return false
    case 'words': {
      let words: unknown
      try {
        words = JSON.parse(`[${value}]`)
      } catch {
        words = undefined
      }
      if (!Array.isArray(words) || !words.every((w) => typeof w === 'string'))
        bad('quoted texts separated by commas, such as "dolce","espr."')
      event.words = words as string[]
      return false
    }
    case 'rehearsal':
      event.rehearsal = value.startsWith('"')
        ? (jsonString(value) ?? bad('a mark such as A'))
        : value
      return false
    default: {
      const lyric = /^lyric([2-8])?$/.exec(key)
      if (!lyric) fail(MARK_EXPECTED, quoted(token))
      const parts = /^("(?:[^"\\]|\\.)*")(-?)(_?)$/.exec(value)
      const text = parts && jsonString(parts[1]!)
      if (!text)
        bad('a quoted syllable, then "-" when the word goes on and "_" for a held syllable')
      const verse = Number(lyric![1] ?? 1)
      const at = `${event.voice ?? 1}:${verse}`
      const before = lyrics.open.get(at) ?? false
      const goesOn = parts![2] === '-'
      lyrics.open.set(at, goesOn)
      const syllabic: Syllabic | undefined = goesOn
        ? before
          ? 'middle'
          : 'begin'
        : before
          ? 'end'
          : undefined
      ;(event.lyric ??= []).push({
        text: text!,
        ...(verse !== 1 ? { verse } : {}),
        ...(syllabic ? { syllabic } : {}),
        ...(parts![3] ? { extend: true as const } : {}),
      })
      return false
    }
  }
}

/** A text's bars: `|` inside a quoted text (a lyric, words) is not a bar line. */
export const splitBars = (text: string): string[] =>
  text.match(/(?:"(?:[^"\\]|\\.)*"|[^|])+|(?<=^|\|)(?=\||$)/g) ?? ['']

/** A bar text's note words (`C5+E5/4~`), in order. */
export const noteWords = (barText: string): string[] => tokens(barText).filter(isNote)

/**
 * The bars of a compact text, `|` between bars: each bar's events in the order written,
 * with the marks after each note. Throws `BarTextError` on the first fault.
 */
export function parseBarsText(text: string): NoteEvent[][] {
  const lyrics: LyricState = { open: new Map() }
  return splitBars(text).map((barText, b) => {
    const bar = b + 1
    const list = tokens(barText)
    if (!list.length)
      throw new BarTextError(bar, undefined, 'notes such as "C5/4 r/4 E5/2"', 'an empty bar')
    const events: NoteEvent[] = []
    for (let i = 0; i < list.length; i++) {
      const token = list[i]!
      const note = events.length
      const fail = (expected: string, got: string): never => {
        throw new BarTextError(bar, note || undefined, expected, got)
      }
      if (isNote(token)) {
        const { graceMark, ...event } = noteOf(token, (expected, got) => {
          throw new BarTextError(bar, note + 1, expected, got)
        })
        // a grace note's kind follows it; parentheses alone are an acciaccatura
        if (graceMark) event.grace = 'acciaccatura'
        events.push(event)
        continue
      }
      if (!note) fail(NOTE_EXPECTED, quoted(token))
      const event = events[note - 1]!
      if (token === 'acciaccatura' || token === 'appoggiatura') {
        if (!event.grace)
          fail('a grace note in parentheses, such as "(D5)/8", before it', quoted(token))
      }
      if (mark(event, token, list[i + 1], lyrics, fail)) i++
    }
    return events
  })
}
