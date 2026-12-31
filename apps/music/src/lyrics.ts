// SPDX-License-Identifier: Apache-2.0
/**
 * Lyrics entry (docs/spec/music.md, Lyrics entry): where the lyrics field goes next,
 * which `syllabic` a syllable gets, and the `setLyric` ops that write it. Every batch
 * is one history step through `controller.apply`.
 */
import {
  MAX_LYRIC_TEXT,
  sectionContexts,
  splitLyrics,
  type Lyric,
  type MusicDoc,
  type VoiceNo,
} from '@gladoffice/music-core'
import { sameAddress, type Address } from './controller.svelte'
import { voiceOf } from './entry'
import type { DrawnBar } from './notation'
import { isComposing } from '@gladoffice/ui/composing'

/** Where the field is: a sung note and a verse (1-8). */
export interface LyricField {
  at: Address
  verse: number
}
/** How the user ends a syllable (the keys in the field). */
export type LyricEnd =
  | 'space'
  | 'hyphen'
  | 'underscore'
  | 'nextBar'
  | 'previousBar'
  | 'back'
  | 'verseDown'
  | 'verseUp'
  | 'leave'
type Op = Record<string, unknown>
/** What a syllable's end writes, and where the field goes (null: it closes). */
export interface LyricStep {
  ops: Op[]
  next: LyricField | null
  /** words were left out: the track has no more notes for them */
  cut?: boolean
}

const MAX_VERSE = 8

/**
 * The notes of a voice that can take a syllable, in score order: not a rest, not a
 * grace note, not tied from the note before (as `setLyrics` skips them).
 */
export function sungNotes(doc: MusicDoc, track: string, voice: VoiceNo = 1): Address[] {
  const out: Address[] = []
  let tiedIn = false
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((bar, b) => {
      voiceOf(doc, bar, track, contexts[b]!.ticks, voice).forEach((event, n) => {
        if (event.grace) return
        if (event.pitch === null) {
          tiedIn = false
          return
        }
        const continues = tiedIn
        tiedIn = !!event.tie
        if (!continues)
          out.push({
            section: section.id,
            bar: b + 1,
            note: n + 1,
            ...(voice !== 1 ? { voice } : {}),
          })
      })
    })
  }
  return out
}

/** The bars in score order, to compare places. */
function barOrder(doc: MusicDoc): Map<string, number> {
  const order = new Map<string, number>()
  for (const section of doc.sections)
    section.bars.forEach((_, b) => order.set(`${section.id}:${b + 1}`, order.size))
  return order
}
const place = (order: Map<string, number>, a: Address) =>
  (order.get(`${a.section}:${a.bar}`) ?? 0) * 100_000 + a.note

/**
 * Where the field opens: at `from` when it is a sung note, else at the next one in its
 * voice (from the start of the track without a selection; the last one after the end).
 * Undefined when the voice has none.
 */
export function lyricStart(
  doc: MusicDoc,
  track: string,
  voice: VoiceNo,
  from: Address | undefined,
): Address | undefined {
  const sung = sungNotes(doc, track, voice)
  if (!from) return sung[0]
  const order = barOrder(doc)
  const at = place(order, from)
  return sung.find((a) => place(order, a) >= at) ?? sung.at(-1)
}

/** A note's syllable of a verse, in the version the score shows (the default). */
export function lyricOf(
  doc: MusicDoc,
  track: string,
  at: Address,
  verse: number,
): Lyric | undefined {
  const section = doc.sections.find((s) => s.id === at.section)
  const bar = section?.bars[at.bar - 1]
  if (!section || !bar) return undefined
  const ticks = sectionContexts(doc, section)[at.bar - 1]!.ticks
  const event = voiceOf(doc, bar, track, ticks, at.voice ?? 1)[at.note - 1]
  return event?.lyric?.find((l) => l.version === doc.lyrics?.default && (l.verse ?? 1) === verse)
}

interface KeyLike {
  key: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  isComposing?: boolean
  keyCode?: number
}
/**
 * The end a key gives the syllable in the field, or undefined for a typed key. A key of
 * an input method (composing, or Safari's commit key: keyCode 229) never ends it.
 */
export function lyricKey(event: KeyLike): LyricEnd | undefined {
  if (isComposing(event)) return undefined
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined
  switch (event.key) {
    case ' ':
      return event.shiftKey ? 'back' : 'space'
    case '-':
      return 'hyphen'
    case '_':
      return 'underscore'
    case 'Tab':
      return event.shiftKey ? 'previousBar' : 'nextBar'
    case 'ArrowDown':
      return 'verseDown'
    case 'ArrowUp':
      return 'verseUp'
    case 'Enter':
    case 'Escape':
      return 'leave'
  }
  return undefined
}

/**
 * The field's text after an `input` event (an on-screen keyboard sends no key codes):
 * a syllable ended by one space, hyphen or underscore, a phrase holding more of them
 * (pasted), or null while it is still being typed.
 */
export function lyricInput(
  value: string,
): { text: string; end: 'space' | 'hyphen' | 'underscore' } | { phrase: string } | null {
  if (!/[\s_-]/.test(value)) return null
  const single = /^([^\s_-]*)([\s_-])$/.exec(value)
  if (single) {
    const sign = single[2]!
    return {
      text: single[1]!,
      end: sign === '-' ? 'hyphen' : sign === '_' ? 'underscore' : 'space',
    }
  }
  return { phrase: value }
}

function lyricOp(
  track: string,
  at: Address,
  verse: number,
  lyric: { text: string; syllabic?: Lyric['syllabic']; extend?: true } | null,
): Op {
  return {
    op: 'setLyric',
    section: at.section,
    bar: at.bar,
    note: at.note,
    track,
    ...(at.voice && at.voice !== 1 ? { voice: at.voice } : {}),
    verse,
    text: lyric ? lyric.text : null,
    ...(lyric?.syllabic ? { syllabic: lyric.syllabic } : {}),
    ...(lyric?.extend ? { extend: true } : {}),
  }
}

/** The nearest earlier sung note with a syllable of the verse, and that syllable. */
function syllableBefore(
  doc: MusicDoc,
  track: string,
  sung: Address[],
  index: number,
  verse: number,
): { before?: Address; previous?: Lyric } {
  const before = sung
    .slice(0, index)
    .reverse()
    .find((a) => lyricOf(doc, track, a, verse))
  return { before, previous: before && lyricOf(doc, track, before, verse) }
}

const open = (lyric: Lyric | undefined) =>
  lyric?.syllabic === 'begin' || lyric?.syllabic === 'middle'
const same = (a: Lyric | undefined, b: { text: string; syllabic?: string; extend?: true } | null) =>
  (a?.text ?? null) === (b?.text ?? null) &&
  (a?.syllabic ?? '') === (b?.syllabic ?? '') &&
  !!a?.extend === !!b?.extend

/**
 * Write the syllable `text` at the field as the user ends it (docs/spec/music.md, Lyrics
 * entry, Keys in the field) and move the field on. Nothing is written when the note's
 * syllable would stay as it is; an empty field removes it, and a hyphen or underscore at
 * the start of an empty field marks the syllable before instead.
 */
export function endLyric(
  doc: MusicDoc,
  track: string,
  field: LyricField,
  text: string,
  end: LyricEnd,
): LyricStep {
  const { at, verse } = field
  const sung = sungNotes(doc, track, at.voice ?? 1)
  const index = Math.max(
    0,
    sung.findIndex((a) => sameAddress(a, at)),
  )
  const order = barOrder(doc)
  const { before, previous } = syllableBefore(doc, track, sung, index, verse)
  const current = lyricOf(doc, track, at, verse)
  // a syllable left as it was stays byte for byte (its spaces too)
  const word = text === current?.text ? text : text.trim()
  if (word.length > MAX_LYRIC_TEXT) {
    const spread = pasteLyrics(doc, track, field, word)
    return end === 'leave' ? { ...spread, next: null } : spread
  }
  const ops: Op[] = []
  let next: Lyric | { text: string; syllabic?: Lyric['syllabic']; extend?: true } | null = null
  if (word) {
    const keep = ['nextBar', 'previousBar', 'back', 'verseDown', 'verseUp', 'leave'].includes(end)
    const syllabic: Lyric['syllabic'] =
      end === 'hyphen'
        ? open(previous)
          ? 'middle'
          : 'begin'
        : keep && (word === current?.text || open(current))
          ? current!.syllabic
          : open(previous)
            ? 'end'
            : undefined
    const extend = end === 'underscore' || (keep && current?.extend) ? true : undefined
    next = { text: word, ...(syllabic ? { syllabic } : {}), ...(extend ? { extend } : {}) }
  } else if ((end === 'hyphen' || end === 'underscore') && before && previous) {
    // an empty field: the sign marks the syllable before
    // a hyphen reopens a word's last syllable as a middle, else starts a word there
    const reopen = () =>
      open(syllableBefore(doc, track, sung, sung.indexOf(before), verse).previous)
        ? ('middle' as const)
        : ('begin' as const)
    const marked =
      end === 'hyphen'
        ? { ...previous, syllabic: open(previous) ? previous.syllabic : reopen() }
        : { ...previous, extend: true as const }
    if (!same(previous, marked)) ops.push(lyricOp(track, before, verse, marked))
  }
  if (!same(current, next)) ops.push(lyricOp(track, at, verse, next))
  const to = (i: number): LyricStep => ({
    ops,
    next: { at: sung[Math.max(0, Math.min(sung.length - 1, i))] ?? at, verse },
  })
  const barOf = (a: Address) => order.get(`${a.section}:${a.bar}`) ?? 0
  switch (end) {
    case 'space':
    case 'hyphen':
      return to(index + 1)
    case 'underscore':
      return to(index + (word ? 2 : 1))
    case 'back':
      return to(index - 1)
    case 'nextBar': {
      const i = sung.findIndex((a) => barOf(a) > barOf(at))
      return to(i < 0 ? index : i)
    }
    case 'previousBar': {
      const last = sung
        .slice(0, index)
        .reverse()
        .find((a) => barOf(a) < barOf(at))
      return to(last ? sung.findIndex((a) => barOf(a) === barOf(last)) : index)
    }
    case 'verseDown':
      return { ops, next: { at, verse: Math.min(MAX_VERSE, verse + 1) } }
    case 'verseUp':
      return { ops, next: { at, verse: Math.max(1, verse - 1) } }
    case 'leave':
      return { ops, next: null }
  }
}

/**
 * A phrase typed or pasted into the field, written over the following sung notes as
 * `setLyrics` does, in one batch: what does not fit on the track is left out (`cut`). The field
 * goes to the note after the last one written.
 */
export function pasteLyrics(
  doc: MusicDoc,
  track: string,
  field: LyricField,
  text: string,
): LyricStep {
  const { at, verse } = field
  const sung = sungNotes(doc, track, at.voice ?? 1)
  const index = Math.max(
    0,
    sung.findIndex((a) => sameAddress(a, at)),
  )
  const ops: Op[] = []
  const steps = splitLyrics(text, sung.length - index)
  // a phrase that goes on from an open word ends it (or continues it)
  const first = steps[0]
  if (first && !('hold' in first) && open(syllableBefore(doc, track, sung, index, verse).previous))
    first.syllabic = first.syllabic === 'begin' ? 'middle' : (first.syllabic ?? 'end')
  let i = index
  for (const step of steps) {
    const note = sung[i]
    if (!note) break
    i++
    if ('hold' in step) {
      if (lyricOf(doc, track, note, verse)) ops.push(lyricOp(track, note, verse, null))
    } else ops.push(lyricOp(track, note, verse, step))
  }
  const cut = steps.slice(i - index).some((step) => !('hold' in step))
  return { ops, next: { at: sung[Math.min(i, sung.length - 1)] ?? at, verse }, cut }
}

/**
 * Where the field sits in its system: centred under the note at its verse's lyric line,
 * as `drawLyrics` places the words (x, the baseline y and the font size).
 */
export function lyricFieldAt(
  bars: DrawnBar[],
  track: string,
  field: LyricField,
): { x: number; y: number; size: number } | undefined {
  const { at, verse } = field
  const bar = bars.find((b) => b.section === at.section && b.bar === at.bar)
  const staff = bar?.staves.find((s) => s.track === track)
  const event = staff?.events.find((e) => e.note === at.note && e.voice === (at.voice ?? 1))
  if (!staff?.lyrics || !event) return undefined
  const { base, line, size, rows } = staff.lyrics
  const above = rows.filter(
    (r) => r.verse < verse || (r.verse === verse && !!r.voice && r.voice < event.voice),
  )
  return { x: event.mid, y: base + above.length * line, size }
}
