// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladmusic` text (docs/spec/music/format-ops.md, File format): a JSON envelope whose
 * bars, notes and auto patterns are compact strings, one per bar. `readMusicText` turns the
 * text into the score model without the strict gate (`parseMusicFile` in file.ts adds it);
 * `writeMusicText` writes a score in the file's fixed order and layout.
 */
import { readVersion } from '@gladoffice/gladformat/version'
import { FILE_MINOR, FILE_SCHEMA } from './file-version'
import { lowestMinor } from './file-minor'
import { readClef, writeClefs } from './clefs'
import { readCurve, writeCurves } from './curves'
import { writeMusicMeta } from './file-meta'
import {
  ARTICULATIONS,
  DYNAMICS,
  ORNAMENTS,
  OTTAVAS,
  paramSpecs,
  sectionContexts,
  voiceEvents,
  VOICE_NUMBERS,
  type AutoPattern,
  type Bar,
  type ChordSlot,
  type DurationBase,
  type Extensions,
  type Lyric,
  type MusicDoc,
  type NoteEvent,
  type Ornament,
  type PatternOverrides,
  type Section,
  type Track,
} from './model'
import { knownPreset, renamedInstrument } from './preset-compat'
import { namesFor, parsePitchName } from './theory'

/** The synth version this app plays and writes (docs/format/gladmusic.md, `synth`). */
export const SYNTH_VERSION = 1

/**
 * Reading a file of a newer minor version: unknown keys and marks are skipped instead of
 * refused. Set only while `readMusicFileText` reads such a file (reading is synchronous).
 */
let lenient = false

export class MusicFileError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(path ? `${path}: ${message}` : message)
  }
}

// ── values ────────────────────────────────────────────────────────────

/** A number as JSON writes it, with float noise rounded off. */
export function num(value: number): string {
  return JSON.stringify(Math.round(value * 1e6) / 1e6)
}

const BARE = /^[^\s{}\\;,=@]+$/

/** Text bare when it is safe, else braced with `\}` and `\\` escaped. */
function text(value: string, bare = BARE.test(value)): string {
  return bare ? value : `{${value.replace(/[\\}]/g, (c) => `\\${c}`)}}`
}

/** A kept MusicXML element as text: braced when it holds a `|`, which setBarNotes reads as a bar line. */
const keptText = (xml: string) => text(xml, BARE.test(xml) && !xml.includes('|'))

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const ALTER: Record<string, number> = { '': 0, '#': 1, '##': 2, b: -1, bb: -2 }
const PITCH = /^([A-G])(##|#|bb|b)?(-?\d+)$/

/** A pitch name an event keeps when it is not the key's (`NoteEvent.spelled`). */
export const WRITTEN_PITCH = /^[A-G](##|#|bb|b)?(-1|\d)$/

// ── reading tokens ────────────────────────────────────────────────────

/** A fault in a bar, event or pattern string (the grammar in docs/format/gladmusic.md). */
export class Grammar extends Error {}
const fail = (message: string): never => {
  throw new Grammar(message)
}

/** Splits at `sep` outside braced text. */
function split(line: string, sep: string): string[] {
  const out: string[] = []
  let start = 0
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '{') {
      i = closing(line, i)
    } else if (c === sep) {
      out.push(line.slice(start, i))
      start = i + 1
    }
  }
  out.push(line.slice(start))
  return out
}

/** The index of the `}` that closes the brace at `open`. */
function closing(line: string, open: number): number {
  for (let i = open + 1; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '}') return i
  }
  return fail(`"${line.slice(open)}" has no closing brace`)
}

/** Reads text written by `text`; the whole value, or `rest` gets what follows a braced one. */
function readText(value: string, rest?: (after: string) => void): string {
  if (!value.startsWith('{')) {
    if (!value) fail('empty text is written {}')
    rest?.('')
    return value
  }
  const end = closing(value, 0)
  const after = value.slice(end + 1)
  if (rest) rest(after)
  else if (after) fail(`"${after}" after braced text`)
  return value.slice(1, end).replace(/\\(.)/g, '$1')
}

/** JSON's number syntax: what `num` writes, and nothing Number() reads besides (0x10, .5). */
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/
const WHOLE = /^-?(?:0|[1-9]\d*)$/

function readNumber(value: string): number {
  const n = JSON_NUMBER.test(value) ? Number(value) : NaN
  return Number.isFinite(n) ? n : fail(`"${value}" is not a number`)
}
const readInt = (value: string) =>
  WHOLE.test(value) ? Number(value) : fail(`"${value}" is not a whole number`)
const numbers = (value: string) => (value === '' ? [] : value.split(',').map(readNumber))

function readPitch(token: string): number {
  const m = PITCH.exec(token) ?? fail(`"${token}" is not a pitch such as C4, F#5 or Bb3`)
  return (Number(m[3]) + 1) * 12 + NATURAL[m[1]!]! + ALTER[m[2] ?? '']!
}
const readPitches = (value: string) => value.split('+').map(readPitch)

function oneOf<T extends string>(value: string, allowed: readonly T[], what: string): T {
  return (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fail(`"${value}" is not ${what} (${allowed.join(', ')})`)
}

const BASES: DurationBase[] = [1, 2, 4, 8, 16, 32, 64]

// ── events ────────────────────────────────────────────────────────────

const LETTER_VOICE = /^v([2-8]):$/
const TUPLET = /^([1-9]\d*):([1-9]\d*)\/([1-9]\d*)$/

function writeEvent(e: NoteEvent, names: string[]): string {
  const name = (p: number) =>
    e.spelled?.find((n) => parsePitchName(n) === p) ?? names[p] ?? String(p)
  let out = e.pitch === null ? 'r' : [e.pitch, ...(e.chord ?? [])].map(name).join('+')
  out += `/${e.dur.base}${'.'.repeat(e.dur.dots ?? 0)}`
  if (e.tie) out += e.tie === true ? '~' : `~${e.tie.map(name).join('+')}`
  if (e.vel !== undefined) out += `@${num(e.vel)}`
  const marks: string[] = []
  if (e.tuplet) marks.push(`${e.tuplet.n}:${e.tuplet.m}/${e.tuplet.unit}`)
  if (e.grace) marks.push(e.grace)
  if (e.art) marks.push(...e.art)
  if (e.dyn) marks.push(e.dyn)
  if (e.hairpin) marks.push(`hairpin=${e.hairpin}`)
  if (e.pedal) marks.push(`pedal=${e.pedal}`)
  if (e.slur) {
    marks.push(...(e.slur.end ?? []).map((n) => `${n})`))
    marks.push(...(e.slur.start ?? []).map((n) => `(${n}`))
  }
  if (e.hairpinText) {
    marks.push(`hairpinText=${text(e.hairpinText.text)}`)
    if (e.hairpinText.dashes) marks.push('dashes')
  }
  if (e.trem)
    marks.push(
      `trem=${[e.trem.marks, e.trem.pair ? 'pair' : '', e.trem.unmeasured ? 'unmeasured' : ''].filter(Boolean).join(',')}`,
    )
  if (e.orn) marks.push(`orn=${ornamentText(e.orn, name)}`)
  if (e.tech) marks.push(e.tech)
  if (e.ottava) marks.push(`ottava=${e.ottava}`)
  for (const word of e.words ?? []) marks.push(`words=${text(word)}`)
  if (e.rehearsal !== undefined) marks.push(`rehearsal=${text(e.rehearsal)}`)
  if (e.arp) marks.push(`arp=${e.arp}`)
  if (e.chordVel) marks.push(`chordVel=${e.chordVel.map(num).join(',')}`)
  if (e.strings) marks.push(`strings=${e.strings.join(',')}`)
  if (e.pedalAt) marks.push(`pedalAt=${e.pedalAt.map((p) => `${num(p.at)}:${p.pedal}`).join(',')}`)
  if (e.soundLevel !== undefined) marks.push(`soundLevel=${num(e.soundLevel)}`)
  for (const lyric of e.lyric ?? []) marks.push(lyricText(lyric))
  if (e.blend) marks.push('blend')
  for (const x of e.extra ?? [])
    marks.push(`xml${x.pitch === undefined ? '' : `[${name(x.pitch)}]`}=${keptText(x.xml)}`)
  return marks.length ? `${out};${marks.join(';')}` : out
}

function ornamentText(o: Ornament, name: (p: number) => string): string {
  return [
    o.type,
    o.upper !== undefined ? `upper=${name(o.upper)}` : '',
    o.lower !== undefined ? `lower=${name(o.lower)}` : '',
    o.accUpper !== undefined ? `accUpper=${o.accUpper}` : '',
    o.accLower !== undefined ? `accLower=${o.accLower}` : '',
    o.line ? 'line' : '',
  ]
    .filter(Boolean)
    .join(',')
}

function lyricText(l: Lyric): string {
  const bare = BARE.test(l.text) && !/^-|[-_]$/.test(l.text)
  const before = l.syllabic === 'middle' || l.syllabic === 'end' ? '-' : ''
  const after = l.syllabic === 'begin' || l.syllabic === 'middle' ? '-' : ''
  const verse = l.verse !== undefined && l.verse !== 1 ? l.verse : ''
  return `lyric[${l.version}]${verse}=${before}${text(l.text, bare)}${after}${l.extend ? '_' : ''}`
}

function readLyric(version: string, verse: string, value: string): Lyric {
  let v = value
  const lead = v.startsWith('-')
  if (lead) v = v.slice(1)
  let tail = ''
  let body: string
  if (v.startsWith('{')) {
    body = readText(v, (after) => (tail = after))
  } else {
    const m = /^(.*?)(-?)(_?)$/.exec(v)!
    body = readText(m[1]!)
    tail = m[2]! + m[3]!
  }
  if (!/^-?_?$/.test(tail)) fail(`"${tail}" after a syllable (only - and _)`)
  const trail = tail.startsWith('-')
  const lyric: Lyric = { text: body, version }
  if (verse) lyric.verse = readInt(verse)
  const syllabic = lead ? (trail ? 'middle' : 'end') : trail ? 'begin' : undefined
  if (syllabic) lyric.syllabic = syllabic
  if (tail.endsWith('_')) lyric.extend = true
  return lyric
}

function readEvent(token: string, voice: number, names?: string[]): NoteEvent {
  const [core, ...marks] = split(token, ';')
  const m =
    /^([^/]+)\/(\d+)(\.{0,2})(?:~([^@]*))?(?:@(.+))?$/.exec(core!) ??
    fail(`"${core}" is not an event such as C4/4, r/8 or C4+E4/2.~@0.8`)
  const event: NoteEvent = { pitch: null, dur: { base: 4 } }
  if (m[1] !== 'r') {
    const pitches = readPitches(m[1]!)
    event.pitch = pitches[0]!
    if (pitches.length > 1) event.chord = pitches.slice(1)
    const own = (n: string, i: number) => n !== names![pitches[i]!] && WRITTEN_PITCH.test(n)
    const spelled = names ? m[1]!.split('+').filter(own) : []
    if (spelled.length) event.spelled = spelled
  }
  const base = Number(m[2]) as DurationBase
  if (!BASES.includes(base) || m[2] !== String(base))
    fail(`"${m[2]}" is not a duration (1, 2, 4, 8, 16, 32 or 64)`)
  event.dur = m[3] ? { base, dots: m[3].length as 1 | 2 } : { base }
  if (m[4] !== undefined) event.tie = m[4] === '' ? true : readPitches(m[4])
  if (m[5] !== undefined) event.vel = readNumber(m[5])
  if (voice > 1) event.voice = voice as NoteEvent['voice']
  for (const mark of marks) readMark(event, mark)
  return event
}

function readMark(e: NoteEvent, mark: string): void {
  const tuplet = TUPLET.exec(mark)
  if (tuplet) {
    e.tuplet = {
      n: Number(tuplet[1]),
      m: Number(tuplet[2]),
      unit: Number(tuplet[3]) as DurationBase,
    }
    return
  }
  const slur = /^(?:\(([1-9]\d*)|([1-9]\d*)\))$/.exec(mark)
  if (slur) {
    e.slur ??= {}
    if (slur[1]) (e.slur.start ??= []).push(Number(slur[1]))
    else (e.slur.end ??= []).push(Number(slur[2]))
    return
  }
  if ((ARTICULATIONS as readonly string[]).includes(mark)) {
    ;(e.art ??= []).push(mark as (typeof ARTICULATIONS)[number])
    return
  }
  if ((DYNAMICS as readonly string[]).includes(mark)) {
    e.dyn = mark as NoteEvent['dyn']
    return
  }
  switch (mark) {
    case 'acciaccatura':
    case 'appoggiatura':
      e.grace = mark
      return
    case 'pizz':
    case 'arco':
      e.tech = mark
      return
    case 'blend':
      e.blend = true
      return
    case 'dashes':
      if (!e.hairpinText) fail('"dashes" follows a hairpinText mark')
      e.hairpinText!.dashes = true
      return
  }
  const eq = mark.indexOf('=')
  if (eq < 0) {
    if (lenient) return
    fail(`"${mark}" is not a mark`)
  }
  const name = mark.slice(0, eq)
  const value = mark.slice(eq + 1)
  // `lyric[ID]=` is verse 1 of version ID; `lyric[ID]1=` would not write back the same, and a
  // lyric names its version (docs/format/gladmusic.md, Lyric versions)
  const lyric = /^lyric\[([A-Za-z0-9][A-Za-z0-9-]{0,23})\]((?!1$)[1-9]\d*)?$/.exec(name)
  if (lyric) {
    ;(e.lyric ??= []).push(readLyric(lyric[1]!, lyric[2] ?? '', value))
    return
  }
  const xml = /^xml(?:\[([^\]]+)\])?$/.exec(name)
  if (xml) {
    const kept = { xml: readText(value) }
    ;(e.extra ??= []).push(xml[1] === undefined ? kept : { ...kept, pitch: readPitch(xml[1]) })
    return
  }
  switch (name) {
    case 'hairpin':
      e.hairpin = oneOf(value, ['cresc', 'dim', 'end'] as const, 'a hairpin')
      return
    case 'pedal':
      e.pedal = oneOf(value, ['down', 'up', 'change'] as const, 'a pedal mark')
      return
    case 'hairpinText':
      e.hairpinText = { text: readText(value) }
      return
    case 'trem': {
      const [marks, ...flags] = value.split(',')
      e.trem = { marks: readInt(marks!) as 1 | 2 | 3 | 4 }
      for (const flag of flags)
        e.trem[oneOf(flag, ['pair', 'unmeasured'] as const, 'a tremolo flag')] = true
      return
    }
    case 'orn':
      e.orn = readOrnament(value)
      return
    case 'ottava':
      e.ottava = oneOf(value, OTTAVAS, 'an ottava')
      return
    case 'words':
      ;(e.words ??= []).push(readText(value))
      return
    case 'rehearsal':
      e.rehearsal = readText(value)
      return
    case 'arp':
      e.arp = oneOf(value, ['up', 'down'] as const, 'an arpeggio')
      return
    case 'chordVel':
      e.chordVel = numbers(value)
      return
    case 'strings':
      e.strings = value.split(',').map(readInt)
      return
    case 'pedalAt':
      e.pedalAt = value.split(',').map((item) => {
        const [at, pedal] = item.split(':')
        return {
          at: readNumber(at!),
          pedal: oneOf(pedal ?? '', ['down', 'up', 'change'] as const, 'a pedal mark'),
        }
      })
      return
    case 'soundLevel':
      e.soundLevel = readNumber(value)
      return
  }
  if (!lenient) fail(`"${name}" is not a mark`)
}

function readOrnament(value: string): Ornament {
  const [type, ...rest] = value.split(',')
  const orn: Ornament = { type: oneOf(type!, ORNAMENTS, 'an ornament') }
  for (const part of rest) {
    if (part === 'line') {
      orn.line = true
      continue
    }
    const [key, v] = part.split('=')
    if (key === 'upper' || key === 'lower') orn[key] = readPitch(v ?? '')
    else if (key === 'accUpper' || key === 'accLower')
      orn[key] = readInt(v ?? '') as Ornament['accUpper']
    else fail(`"${part}" is not an ornament field (upper, lower, accUpper, accLower, line)`)
  }
  return orn
}

/** One track's events in one bar, voice by voice. */
export function writeEvents(events: NoteEvent[], key: string): string {
  const names = namesFor(key)
  const groups: string[] = []
  for (const voice of VOICE_NUMBERS) {
    const own = voiceEvents(events, voice)
    if (!own.length) continue
    const line = own.map((e) => writeEvent(e, names)).join(' ')
    groups.push(voice === 1 ? line : `v${voice}: ${line}`)
  }
  return groups.join(' ')
}

/** Reads an event string (`writeEvents`) back into events; with `key`, spellings not the key's are kept. */
export function readEvents(line: string, key?: string): NoteEvent[] {
  const names = key === undefined ? undefined : namesFor(key)
  const events: NoteEvent[] = []
  if (line === '') return events
  let voice = 1
  for (const token of split(line, ' ')) {
    const switched = LETTER_VOICE.exec(token)
    if (switched) voice = Number(switched[1])
    else events.push(readEvent(token, voice, names))
  }
  return events
}

// ── bars ──────────────────────────────────────────────────────────────

const BAR_FLAGS = ['segno', 'coda', 'repeatStart', 'fine', 'toCoda'] as const

function chordText(c: ChordSlot): string {
  const bare = BARE.test(c.symbol) && !(BAR_FLAGS as readonly string[]).includes(c.symbol)
  return `${text(c.symbol, bare)}${c.beat === 1 ? '' : `@${c.beat}`}`
}

export function writeBar(b: Bar): string {
  const out: string[] = []
  if (b.key !== undefined) out.push(`key=${text(b.key)}`)
  if (b.timeSig) out.push(`timeSig=${b.timeSig[0]}/${b.timeSig[1]}`)
  if (b.partial !== undefined) out.push(`partial=${num(b.partial)}`)
  if (b.tempo !== undefined) out.push(`tempo=${num(b.tempo)}`)
  if (b.ramp)
    out.push(
      `ramp=${num(b.ramp.bpm)}:${num(b.ramp.bars)}${b.ramp.at === undefined ? '' : `:${num(b.ramp.at)}`}`,
    )
  if (b.tempoAt) out.push(`tempoAt=${b.tempoAt.map((t) => `${num(t.at)}:${num(t.bpm)}`).join(',')}`)
  out.push(...writeClefs(b), ...writeCurves(b))
  if (b.segno) out.push('segno')
  if (b.coda) out.push('coda')
  if (b.repeatStart) out.push('repeatStart')
  if (b.ending) out.push(`ending=${b.ending.join(',')}`)
  for (const c of b.chords ?? []) out.push(chordText(c))
  if (b.repeatEnd !== undefined) out.push(`repeatEnd=${num(b.repeatEnd)}`)
  if (b.fine) out.push('fine')
  if (b.toCoda) out.push('toCoda')
  if (b.jump) out.push(`jump=${b.jump}`)
  for (const x of b.extra ?? []) out.push(`xml[${x.track}]@${x.at}=${keptText(x.xml)}`)
  return out.join(' ')
}
const KEPT_BAR_XML = /^xml\[([^\]]+)\]@([^=]*)=([\s\S]*)$/

type BarMarks = Omit<Bar, 'notes' | 'patterns'>

export function readBar(line: string): BarMarks {
  const bar: BarMarks = {}
  if (line === '') return bar
  for (const token of split(line, ' ')) {
    if ((BAR_FLAGS as readonly string[]).includes(token)) {
      bar[token as (typeof BAR_FLAGS)[number]] = true
      continue
    }
    if (readClef(token, bar) || readCurve(token, bar)) continue
    const kept = KEPT_BAR_XML.exec(token)
    if (kept) {
      const at = readInt(kept[2]!)
      ;(bar.extra ??= []).push({ track: kept[1]!, at, xml: readText(kept[3]!) })
      continue
    }
    const mark = /^(key|timeSig|partial|tempo|ramp|tempoAt|ending|repeatEnd|jump)=(.*)$/.exec(token)
    // bare text holds no "=": an unknown name=value is a mark of a newer version
    if (!mark && !token.startsWith('{') && token.includes('=')) {
      if (lenient) continue
      fail(`"${token.slice(0, token.indexOf('='))}" is not a bar mark`)
    }
    if (!mark) {
      let beat = '1'
      const symbol = token.startsWith('{')
        ? readText(token, (after) => {
            if (after && !/^@\d+$/.test(after)) fail(`"${after}" after a chord symbol`)
            if (after) beat = after.slice(1)
          })
        : readText(token.split('@')[0]!)
      if (!token.startsWith('{') && token.includes('@')) beat = token.slice(token.indexOf('@') + 1)
      ;(bar.chords ??= []).push({ beat: readInt(beat), symbol })
      continue
    }
    const value = mark[2]!
    switch (mark[1]) {
      case 'key':
        bar.key = readText(value)
        break
      case 'timeSig': {
        const [n, d] = value.split('/')
        bar.timeSig = [readInt(n!), readInt(d ?? '')]
        break
      }
      case 'partial':
        bar.partial = readNumber(value)
        break
      case 'tempo':
        bar.tempo = readNumber(value)
        break
      case 'ramp': {
        const [bpm, bars, at] = value.split(':')
        bar.ramp = { bpm: readNumber(bpm!), bars: readNumber(bars ?? '') }
        if (at !== undefined) bar.ramp.at = readNumber(at)
        break
      }
      case 'tempoAt':
        bar.tempoAt = value.split(',').map((item) => {
          const [at, bpm] = item.split(':')
          return { at: readNumber(at!), bpm: readNumber(bpm ?? '') }
        })
        break
      case 'ending':
        bar.ending = value.split(',').map(readInt)
        break
      case 'repeatEnd':
        bar.repeatEnd = readNumber(value)
        break
      case 'jump':
        bar.jump = oneOf(value, ['dc', 'ds'] as const, 'a jump')
        break
    }
  }
  return bar
}

// ── patterns ──────────────────────────────────────────────────────────

/** An auto pattern as a pattern string; `silent` is null. */
export function writePattern(p: AutoPattern | null): string {
  if (!p) return 'silent'
  switch (p.role) {
    case 'pad':
      return `pad low=${num(p.low)}`
    case 'arp':
      return `arp low=${num(p.low)} rootLow=${num(p.rootLow)} order=${p.order.join(',')} rate=${p.rate} velocities=${p.velocities.map(num).join(',')}`
    case 'bass':
      return `bass low=${num(p.low)} hits=${p.hits.map((h) => `${num(h.beat)}:${num(h.dur)}:${num(h.interval)}`).join(',')}`
    case 'drums':
      return `drums steps=${p.steps.map(num).join(',')}${p.pitch !== undefined ? ` pitch=${num(p.pitch)}` : ''}`
  }
}

/** Reads a pattern string (`writePattern`). */
export function readPattern(line: string): AutoPattern | null {
  if (line === 'silent') return null
  const [role, ...parts] = line.split(' ')
  const fields = new Map<string, string>()
  for (const part of parts) {
    const eq = part.indexOf('=')
    if (eq < 0) fail(`"${part}" is not name=value`)
    fields.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const take = (name: string) => {
    const value = fields.get(name) ?? fail(`a ${role} pattern needs ${name}=`)
    fields.delete(name)
    return value
  }
  let pattern: AutoPattern
  switch (role) {
    case 'pad':
      pattern = { role, low: readNumber(take('low')) }
      break
    case 'arp':
      pattern = {
        role,
        low: readNumber(take('low')),
        rootLow: readNumber(take('rootLow')),
        order: numbers(take('order')),
        rate: readNumber(take('rate')) as 4 | 8 | 16,
        velocities: numbers(take('velocities')),
      }
      break
    case 'bass':
      pattern = {
        role,
        low: readNumber(take('low')),
        hits: (fields.get('hits') === '' ? [] : take('hits').split(',')).map((hit) => {
          const [beat, dur, interval] = hit.split(':')
          return {
            beat: readNumber(beat!),
            dur: readNumber(dur ?? ''),
            interval: readNumber(interval ?? ''),
          }
        }),
      }
      fields.delete('hits')
      break
    case 'drums': {
      pattern = { role, steps: numbers(take('steps')) }
      if (fields.has('pitch')) pattern.pitch = readNumber(take('pitch'))
      break
    }
    default:
      return fail(`"${role}" is not a pattern (silent, pad, arp, bass or drums)`)
  }
  if (!lenient)
    for (const name of fields.keys()) fail(`"${name}" is not a field of a ${role} pattern`)
  return pattern
}

// ── the envelope ──────────────────────────────────────────────────────

/** A bar object: always opened, one key per line, each string on its line. */
class BarObject {
  constructor(readonly entries: [string, string][]) {}
}

/** An `extensions` object or a kept voice: written as it is, its numbers as JSON writes them. */
class Verbatim {
  constructor(readonly value: object) {}
}
const verbatim = (extensions: Extensions | undefined) =>
  extensions ? { extensions: new Verbatim(extensions) } : {}

/** Records in the track order, other keys after. */
function byTracks<T>(record: Record<string, T>, order: string[]): [string, T][] {
  const keys = Object.keys(record)
  return [
    ...order.filter((id) => keys.includes(id)),
    ...keys.filter((k) => !order.includes(k)),
  ].map((k) => [k, record[k] as T])
}

const nonEmpty = (record: object | undefined): record is object =>
  !!record && Object.keys(record).length > 0

/** The key of a bar object that holds the bar string; never a track id. */
export const BAR_KEY = 'bar'

/** A bar: its tracks' strings in the track order, then its bar string, always written. */
function barValue(bar: Bar, key: string, order: string[]): BarObject {
  const strings: Record<string, string> = {}
  for (const [id, events] of Object.entries(bar.notes)) strings[id] = writeEvents(events, key)
  for (const [id, p] of Object.entries(bar.patterns ?? {})) strings[id] = writePattern(p)
  return new BarObject([...byTracks(strings, order), [BAR_KEY, writeBar(bar)]])
}

function sectionValue(doc: MusicDoc, s: Section, order: string[]): Record<string, unknown> {
  const contexts = sectionContexts(doc, s)
  return {
    id: s.id,
    name: s.name,
    ...(nonEmpty(s.patterns)
      ? {
          patterns: Object.fromEntries(
            byTracks(s.patterns, order).map(([k, p]) => [k, writePattern(p)]),
          ),
        }
      : {}),
    ...(nonEmpty(s.mix)
      ? {
          mix: Object.fromEntries(
            byTracks(s.mix, order).map(([k, v]) => [
              k,
              {
                ...(v.gainDb !== undefined ? { gainDb: v.gainDb } : {}),
                ...(v.mute ? { mute: v.mute } : {}),
                ...(v.cutTails ? { cutTails: v.cutTails } : {}),
              },
            ]),
          ),
        }
      : {}),
    ...(s.cutTails ? { cutTails: s.cutTails } : {}),
    bars: s.bars.map((bar, b) => barValue(bar, contexts[b]!.key, order)),
    ...verbatim(s.extensions),
  }
}

function trackValue(t: Track): Record<string, unknown> {
  // the preset's own parameters first; an unknown preset's as written
  const specs = knownPreset(t.instrument.preset) ? Object.keys(paramSpecs(t.instrument.preset)) : []
  const keys = Object.keys(t.instrument.params)
  const params = Object.fromEntries(
    [...specs.filter((k) => keys.includes(k)), ...keys.filter((k) => !specs.includes(k))].map(
      (k) => [k, t.instrument.params[k]!],
    ),
  )
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    ...(t.role ? { role: t.role } : {}),
    ...(t.pattern ? { pattern: writePattern(t.pattern) } : {}),
    instrument: {
      preset: t.instrument.preset,
      // a kept sound and its values, their numbers exactly as JSON writes them (format-ops.md,
      // Kept instrument sounds): a kept voice's steps may be finer than six decimals
      params: t.instrument.voice ? new Verbatim(params) : params,
      ...(t.instrument.voice
        ? { engine: t.instrument.engine, voice: new Verbatim(t.instrument.voice) }
        : {}),
    },
    mix: {
      gainDb: t.mix.gainDb,
      pan: t.mix.pan,
      reverbSend: t.mix.reverbSend,
      mute: t.mix.mute,
      solo: t.mix.solo,
    },
    ...(t.clef ? { clef: t.clef } : {}),
    ...(t.transpose ? { transpose: t.transpose } : {}),
    ...(t.tab ? { tab: t.tab } : {}),
    ...(t.part ? { part: t.part } : {}),
    ...verbatim(t.extensions),
  }
}

function envelope(doc: MusicDoc): Record<string, unknown> {
  const order = doc.tracks.map((t) => t.id)
  const { reverb } = doc.master
  return {
    format: 'gladmusic',
    schema: FILE_SCHEMA,
    ...lowestMinor(doc),
    synth: doc.synth ?? SYNTH_VERSION,
    meta: writeMusicMeta(doc.meta),
    global: {
      bpm: doc.global.bpm,
      key: doc.global.key,
      timeSig: [doc.global.timeSig[0], doc.global.timeSig[1]],
      ...(doc.global.fills ? { fills: true } : {}),
    },
    ...(doc.lyrics
      ? {
          lyrics: {
            default: doc.lyrics.default,
            versions: Object.fromEntries(
              Object.entries(doc.lyrics.versions).map(([id, { lang, name }]) => [
                id,
                { lang, ...(name !== undefined ? { name } : {}) },
              ]),
            ),
          },
        }
      : {}),
    seed: doc.seed,
    form: [...doc.form],
    tracks: doc.tracks.map(trackValue),
    master: {
      reverb: {
        decay: reverb.decay,
        preDelayMs: reverb.preDelayMs,
        damping: reverb.damping,
        wet: reverb.wet,
      },
      driveDb: doc.master.driveDb,
      gainDb: doc.master.gainDb,
      limiter: doc.master.limiter,
      ...(doc.master.compression !== undefined ? { compression: doc.master.compression } : {}),
    },
    ...(doc.reference
      ? {
          reference: {
            name: doc.reference.name,
            hash: doc.reference.hash,
            size: doc.reference.size,
            offsetMs: doc.reference.offsetMs,
            volume: doc.reference.volume,
            muted: doc.reference.muted,
          },
        }
      : {}),
    sections: doc.sections.map((s) => sectionValue(doc, s, order)),
    ...verbatim(doc.extensions),
  }
}

// ── printing ──────────────────────────────────────────────────────────

const WIDTH = 96

/** One line; `exact` writes numbers as JSON writes them (an `extensions` object). */
function inline(value: unknown, exact = false): string {
  if (typeof value === 'number' && !exact) return num(value)
  if (value instanceof Verbatim) return inline(value.value, true)
  if (Array.isArray(value)) return `[${value.map((v) => inline(v, exact)).join(', ')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${JSON.stringify(k)}: ${inline(v, exact)}`)
      .join(', ')}}`
  return JSON.stringify(value)
}

/** Whether the value holds bar objects, which always open up. */
const holdsBars = (value: unknown): boolean =>
  value instanceof BarObject ||
  (Array.isArray(value) && value.some(holdsBars)) ||
  (!!value &&
    typeof value === 'object' &&
    !(value instanceof Verbatim) &&
    Object.values(value).some(holdsBars))

/**
 * Objects that fit in 96 characters on one line; an array's elements each on a line of
 * its own; a bar object one key per line, and what holds one opened up.
 */
function pretty(value: unknown, indent: string, prefix: number, exact = false): string {
  if (value instanceof Verbatim) return pretty(value.value, indent, prefix, true)
  if (!value || typeof value !== 'object') return inline(value, exact)
  const inner = `${indent}  `
  if (value instanceof BarObject)
    return `{\n${value.entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n${indent}}`
  const bars = holdsBars(value)
  if (!bars) {
    const flat = inline(value, exact)
    if (flat.length + indent.length + prefix <= WIDTH) return flat
  }
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    const rows = value.map(
      (v) => inner + (holdsBars(v) ? pretty(v, inner, 0, exact) : inline(v, exact)),
    )
    return `[\n${rows.join(',\n')}\n${indent}]`
  }
  const rows = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      const key = `${JSON.stringify(k)}: `
      return inner + key + pretty(v, inner, key.length, exact)
    })
  return rows.length ? `{\n${rows.join(',\n')}\n${indent}}` : '{}'
}

/** The file's text: the envelope in its fixed order, a bar object per bar, a final newline. */
export function writeMusicText(doc: MusicDoc): string {
  return `${pretty(envelope(doc), '', 0)}\n`
}

// ── reading the envelope ──────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** Runs `read` on the string at `path`, turning a grammar error into `MusicFileError`. */
function at<T>(path: string, value: unknown, read: (line: string) => T): T {
  if (typeof value !== 'string') throw new MusicFileError('expected a string', path)
  try {
    return read(value)
  } catch (error) {
    if (error instanceof Grammar)
      throw new MusicFileError(`${error.message} in ${JSON.stringify(value)}`, path)
    throw error
  }
}

/** One bar object: its bar string, each notes track's events, each auto track's override. */
function readBarObject(raw: unknown, path: string, kinds: Map<string, unknown>, key: string): Bar {
  if (!isRecord(raw))
    throw new MusicFileError('expected a bar object of a string per track and "bar"', path)
  const marks = raw[BAR_KEY] === undefined ? {} : at(`${path}.${BAR_KEY}`, raw[BAR_KEY], readBar)
  const barKey = marks.key ?? key
  const { chords, repeatEnd, fine, toCoda, jump, ...start } = marks
  const notes: Record<string, NoteEvent[]> = {}
  let overrides: PatternOverrides | undefined
  for (const [id, value] of Object.entries(raw)) {
    if (id === BAR_KEY) continue
    const kind = kinds.get(id)
    if (kind === 'notes') notes[id] = at(`${path}.${id}`, value, (l) => readEvents(l, barKey))
    else if (kind === 'auto') (overrides ??= {})[id] = at(`${path}.${id}`, value, readPattern)
    else if (!lenient) throw new MusicFileError(`"${id}" is not a track`, `${path}.${id}`)
  }
  return {
    ...start,
    ...(chords ? { chords } : {}),
    notes,
    ...(overrides ? { patterns: overrides } : {}),
    ...(repeatEnd !== undefined ? { repeatEnd } : {}),
    ...(fine ? { fine } : {}),
    ...(toCoda ? { toCoda } : {}),
    ...(jump ? { jump } : {}),
  }
}

function readSection(raw: unknown, s: number, kinds: Map<string, unknown>, key: string): Section {
  const path = `sections[${s}]`
  if (!isRecord(raw)) throw new MusicFileError('expected a section object', path)
  const { bars, patterns, ...rest } = raw
  if (!Array.isArray(bars))
    throw new MusicFileError('expected an array of bar objects', `${path}.bars`)
  return {
    ...rest,
    bars: bars.map((raw, b) => {
      const bar = readBarObject(raw, `${path}.bars[${b}]`, kinds, key)
      key = bar.key ?? key
      return bar
    }),
    ...(patterns !== undefined ? { patterns: readOverrides(patterns, `${path}.patterns`) } : {}),
  } as Section
}

function readOverrides(value: unknown, path: string): PatternOverrides {
  if (!isRecord(value)) throw new MusicFileError('expected an object of pattern strings', path)
  return Object.fromEntries(
    Object.entries(value).map(([id, line]) => [id, at(`${path}.${id}`, line, readPattern)]),
  )
}

/** A track as written, its pattern read and a renamed instrument under its new names. */
function readTrack(t: unknown, i: number): unknown {
  if (!isRecord(t)) return t
  const { instrument } = t
  return {
    ...t,
    ...(t.pattern !== undefined
      ? { pattern: at(`tracks[${i}].pattern`, t.pattern, readPattern) }
      : {}),
    // format-ops.md, File format › Renamed and removed instruments
    ...(isRecord(instrument) && typeof instrument.preset === 'string' && isRecord(instrument.params)
      ? {
          instrument: renamedInstrument(
            instrument as { preset: string; params: Record<string, number> },
          ),
        }
      : {}),
  }
}

/**
 * The score in a `.gladmusic` text and the file's minor version, read by the grammar but
 * not yet through the strict gate (`readMusicFile`, file.ts). A minor above `FILE_MINOR`
 * is read with unknown keys of bars and unknown marks skipped (format-ops.md, Versions).
 */
export function readMusicFileText(input: string): { doc: MusicDoc; minor: number } {
  let raw: unknown
  try {
    raw = JSON.parse(input.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new MusicFileError(`not JSON (${(error as Error).message})`, '')
  }
  if (!isRecord(raw) || raw.format !== 'gladmusic')
    throw new MusicFileError('not a .gladmusic file ("format" must be "gladmusic")', 'format')
  const newer = readVersion(
    raw,
    { format: 'gladmusic', schema: FILE_SCHEMA, minor: FILE_MINOR },
    (_code, message) => {
      throw new MusicFileError(message, '')
    },
  )
  const { sections, tracks, minor = 0, ...rest } = raw
  if (!Array.isArray(sections)) throw new MusicFileError('expected an array', 'sections')
  if (!Array.isArray(tracks)) throw new MusicFileError('expected an array', 'tracks')
  tracks.forEach((t, i) => {
    if (isRecord(t) && t.id === BAR_KEY)
      throw new MusicFileError(
        `"${BAR_KEY}" is the bar string's key, not a track id`,
        `tracks[${i}].id`,
      )
  })
  const kinds = new Map(tracks.filter(isRecord).map((t) => [String(t.id), t.kind]))
  const { format, schema, synth, meta, global, seed, form, master, ...unknown } = rest
  const key = isRecord(global) ? String(global.key) : ''
  lenient = newer
  try {
    const doc = {
      format,
      schema,
      // the doc holds a synth other than this version's only (the writer writes it always)
      ...(synth === undefined || synth === SYNTH_VERSION ? {} : { synth }),
      meta,
      global,
      seed,
      sections: sections.map((section, s) => readSection(section, s, kinds, key)),
      form,
      tracks: tracks.map((t, i) => readTrack(t, i)),
      master,
      ...unknown,
    } as MusicDoc
    return { doc, minor: minor as number }
  } finally {
    lenient = false
  }
}

/** The score in a `.gladmusic` text, without the strict gate (`parseMusicFile`). */
export function readMusicText(input: string): MusicDoc {
  return readMusicFileText(input).doc
}
