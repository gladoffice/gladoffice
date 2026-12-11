// SPDX-License-Identifier: Apache-2.0
/**
 * The plausibility check of a score read from a print (docs/spec/music-library.md, AI-transcribed
 * pieces): the bars where a reader most likely misread, by fixed rules, with no AI at run time.
 * It only flags; it never changes a note.
 */
import { readFileSync } from 'node:fs'
import {
  checkScore,
  child,
  children,
  exportMusicXml,
  importMusicXml,
  musicXmlText,
  parseMusicFile,
  readXml,
  xmlValue as value,
  type MusicDoc,
  type Xml,
} from '@gladoffice/music-core'

export type Rule =
  | 'bar-length'
  | 'voice-length'
  | 'accidental-sign'
  | 'accidental-key'
  | 'accidental-clash'
  | 'range'
  | 'tie-pitch'
  | 'octave-outlier'
  | 'octave-jump'
  | 'bar-count'
  | 'staff-empty'
  | 'minor-second'

export interface Reason {
  rule: Rule
  /** low: often right in real music, a hint only */
  weight: 'high' | 'low'
  part: string
  detail: string
}
export interface FlaggedBar {
  /** the bar's number as the MusicXML writes it */
  bar: string
  /** 0-based position of the bar in the first part */
  ordinal: number
  reasons: Reason[]
}
export interface Plausibility {
  parts: { id: string; name: string; bars: number }[]
  bars: FlaggedBar[]
  high: number
  low: number
}

interface Note {
  part: string
  staff: number
  voice: string
  ordinal: number
  /** quarters from the start of the part */
  at: number
  dur: number
  /** sounding MIDI pitch; null for a rest */
  midi: number | null
  name: string
  grace: boolean
  tieStart: boolean
  tieStop: boolean
  /** a fermata, breath mark or caesura on it */
  phraseEnd: boolean
}
interface Measure {
  label: string
  start: number
  length: number
  beats: number
  beatType: number
  /** pickup (implicit) or senza misura: any length */
  free: boolean
  /** a repeat sign, ending or double bar line: a short bar there completes another */
  edge: boolean
  voices: Map<string, number>
  emptyStaves: number[]
}
interface Part {
  id: string
  name: string
  measures: Measure[]
  notes: Note[]
}

/** notes off the key with a written sign, and the notes whose missing sign contradicts the bar */
interface Signs {
  signed: number
  unsigned: [ordinal: number, reason: Reason][]
}

const EPS = 1e-6
// a reader's octave slip moves a note by 12; a real leap of more than this in one line is rare
const LEAP = 18
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SIGNS: Record<string, number> = {
  sharp: 1,
  natural: 0,
  flat: -1,
  'double-sharp': 2,
  'sharp-sharp': 2,
  'flat-flat': -2,
  'natural-sharp': 1,
  'natural-flat': -1,
}
const keyAlter = (fifths: number, step: string) =>
  fifths > 0 ? Number('FCGDAEB'.indexOf(step) < fifths) : -Number('BEADGCF'.indexOf(step) < -fifths)
const pitchName = (step: string, alter: number, octave: number) =>
  `${step}${alter > 0 ? '#'.repeat(alter) : 'b'.repeat(-alter)}${octave}`
const midiName = (midi: number) =>
  `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
const num = (node: Xml | undefined, name: string) => Number(value(node, name)) || 0
const round = (n: number) => Math.round(n * 1000) / 1000

function readPart(
  part: Xml,
  name: string,
  signs: Signs,
  flag: (ordinal: number, r: Reason) => void,
): Part {
  const id = part.attrs.id ?? ''
  const measures: Measure[] = []
  const notes: Note[] = []
  let divisions = 1
  let fifths = 0
  let beats = 4
  let beatType = 4
  let senza = false
  let staves = 1
  let transpose = 0
  let start = 0
  children(part, 'measure').forEach((m, ordinal) => {
    let cursor = 0
    let onset = 0
    let max = 0
    let edge = false
    const voices = new Map<string, number>()
    const seen = new Set<number>()
    const carry = new Map<string, number>()
    const sounding = new Map<string, { alter: number; name: string }>()
    for (const el of m.children) {
      if (el.name === 'attributes') {
        divisions = num(el, 'divisions') || divisions
        const key = child(el, 'key')
        if (key) fifths = num(key, 'fifths')
        const time = child(el, 'time')
        if (time) {
          senza = !!child(time, 'senza-misura')
          if (!senza) {
            beats = children(time, 'beats')
              .flatMap((b) => b.text.split('+'))
              .reduce((sum, b) => sum + (Number(b) || 0), 0)
            beatType = num(time, 'beat-type') || 4
          }
        }
        staves = num(el, 'staves') || staves
        const tr = child(el, 'transpose')
        if (tr) transpose = num(tr, 'chromatic') + 12 * num(tr, 'octave-change')
      } else if (el.name === 'backup') cursor -= num(el, 'duration') / divisions
      else if (el.name === 'forward') {
        cursor += num(el, 'duration') / divisions
        max = Math.max(max, cursor)
      } else if (el.name === 'barline') {
        const style = value(el, 'bar-style')
        if (
          child(el, 'repeat') ||
          child(el, 'ending') ||
          /^(light-light|light-heavy|heavy)/.test(style)
        )
          edge = true
      } else if (el.name === 'note') {
        const grace = !!child(el, 'grace')
        const chord = !!child(el, 'chord')
        const dur = grace ? 0 : num(el, 'duration') / divisions
        if (!chord) onset = cursor
        if (!chord && !grace) cursor += dur
        max = Math.max(max, cursor)
        const staff = num(el, 'staff') || 1
        const voice = value(el, 'voice') || '1'
        seen.add(staff)
        if (!chord && !grace)
          voices.set(`${staff}/${voice}`, (voices.get(`${staff}/${voice}`) ?? 0) + dur)
        const notations = children(el, 'notations')
        const ties = [...children(el, 'tie'), ...notations.flatMap((n) => children(n, 'tied'))].map(
          (t) => t.attrs.type,
        )
        const marks = notations.flatMap((n) => [
          ...children(n, 'fermata'),
          ...children(n, 'articulations').flatMap((a) => [
            ...children(a, 'breath-mark'),
            ...children(a, 'caesura'),
          ]),
        ])
        const pitch = child(el, 'pitch')
        const note: Note = {
          part: id,
          staff,
          voice,
          ordinal,
          at: start + onset,
          dur,
          midi: null,
          name: 'rest',
          grace,
          tieStart: ties.includes('start'),
          tieStop: ties.includes('stop'),
          phraseEnd: marks.length > 0,
        }
        if (pitch) {
          const step = value(pitch, 'step')
          const alter = Number(value(pitch, 'alter')) || 0
          const octave = num(pitch, 'octave')
          note.midi = (octave + 1) * 12 + (STEPS[step] ?? 0) + alter + transpose
          note.name = pitchName(step, alter, octave)
          const where = `${staff}:${step}${octave}`
          const sign = value(el, 'accidental')
          const signAlter = SIGNS[sign]
          const at = `${where}@${round(onset)}`
          const same = sounding.get(at)
          if (same && same.alter !== alter)
            flag(ordinal, {
              rule: 'accidental-clash',
              weight: 'high',
              part: name,
              detail: `${same.name} and ${note.name} sound together on one staff`,
            })
          sounding.set(at, { alter, name: note.name })
          if (signAlter !== undefined && signAlter !== alter)
            flag(ordinal, {
              rule: 'accidental-sign',
              weight: 'high',
              part: name,
              detail: `${note.name} carries a ${sign} sign`,
            })
          const implied = carry.get(where) ?? keyAlter(fifths, step)
          if (alter !== keyAlter(fifths, step) && signAlter !== undefined) signs.signed++
          if (signAlter === undefined && !note.tieStop && alter !== implied)
            signs.unsigned.push([
              ordinal,
              {
                rule: 'accidental-key',
                weight: 'high',
                part: name,
                detail: `${note.name} has no accidental, but the key and the bar make it ${pitchName(step, implied, octave)}`,
              },
            ])
          if (signAlter !== undefined) carry.set(where, signAlter)
        }
        notes.push(note)
      }
    }
    const expected = (beats * 4) / beatType
    const length = max > EPS ? max : expected
    measures.push({
      label: m.attrs.number ?? String(ordinal + 1),
      start,
      length,
      beats,
      beatType,
      free: senza || m.attrs.implicit === 'yes',
      edge,
      voices,
      emptyStaves: Array.from({ length: staves }, (_, s) => s + 1).filter((s) => !seen.has(s)),
    })
    start += length
  })
  return { id, name, measures, notes }
}

function barLengths(part: Part, flag: (ordinal: number, r: Reason) => void) {
  const last = part.measures.length - 1
  part.measures.forEach((m, ordinal) => {
    const expected = (m.beats * 4) / m.beatType
    const time = `${m.beats}/${m.beatType}`
    for (const s of m.emptyStaves)
      flag(ordinal, {
        rule: 'staff-empty',
        weight: 'high',
        part: part.name,
        detail: `staff ${s} has neither notes nor rests`,
      })
    if (m.free) return
    if (m.length > expected + EPS)
      flag(ordinal, {
        rule: 'bar-length',
        weight: 'high',
        part: part.name,
        detail: `the bar lasts ${round(m.length)} quarters; ${time} has ${round(expected)}`,
      })
    else if (m.length < expected - EPS && ordinal !== 0 && ordinal !== last) {
      const near = [part.measures[ordinal - 1], m, part.measures[ordinal + 1]].some((x) => x?.edge)
      flag(ordinal, {
        rule: 'bar-length',
        weight: near ? 'low' : 'high',
        part: part.name,
        detail: `the bar lasts ${round(m.length)} quarters; ${time} has ${round(expected)}${near ? ' (beside a repeat or double bar line)' : ''}`,
      })
    }
    const firstVoice = new Map<string, string>()
    for (const key of [...m.voices.keys()].sort()) {
      const staff = key.split('/')[0]!
      if (!firstVoice.has(staff)) firstVoice.set(staff, key)
    }
    for (const [key, sum] of m.voices) {
      const [staff, voice] = key.split('/')
      if (Math.abs(sum - m.length) < EPS) continue
      flag(ordinal, {
        rule: 'voice-length',
        weight: sum > m.length || firstVoice.get(staff!) === key ? 'high' : 'low',
        part: part.name,
        detail: `voice ${voice} of staff ${staff} lasts ${round(sum)} quarters in a bar of ${round(m.length)}`,
      })
    }
  })
}

const lines = (notes: Note[]) => {
  const byLine = new Map<string, Note[]>()
  for (const n of notes) {
    const key = `${n.part}|${n.staff}|${n.voice}`
    byLine.set(key, [...(byLine.get(key) ?? []), n])
  }
  return [...byLine.values()].map((line) => [...line].sort((a, b) => a.at - b.at))
}

function ties(part: Part, flag: (ordinal: number, r: Reason) => void) {
  for (const n of part.notes) {
    if (!n.tieStart || n.midi === null || n.grace) continue
    const end = n.at + n.dur
    const there = part.notes.filter((o) => !o.grace && Math.abs(o.at - end) < EPS)
    if (there.some((o) => o.midi === n.midi)) continue
    const own = there.filter((o) => o.staff === n.staff && o.voice === n.voice)
    flag(n.ordinal, {
      rule: 'tie-pitch',
      weight: 'high',
      part: part.name,
      detail: `${n.name} is tied to ${own.length ? own.map((o) => o.name).join(', ') : 'nothing'}`,
    })
  }
}

interface Event {
  at: number
  end: number
  pitches: number[]
  rest: boolean
  phraseEnd: boolean
  ordinal: number
}

function leaps(part: Part, flag: (ordinal: number, r: Reason) => void) {
  for (const line of lines(part.notes.filter((n) => !n.grace))) {
    const events: Event[] = []
    for (const n of line) {
      const last = events.at(-1)
      if (last && Math.abs(last.at - n.at) < EPS) {
        if (n.midi !== null) last.pitches.push(n.midi)
        last.phraseEnd ||= n.phraseEnd
        continue
      }
      events.push({
        at: n.at,
        end: n.at + n.dur,
        pitches: n.midi === null ? [] : [n.midi],
        rest: n.midi === null,
        phraseEnd: n.phraseEnd,
        ordinal: n.ordinal,
      })
    }
    const phraseStart = (i: number) => {
      const prev = events[i - 1]
      const cur = events[i]!
      return (
        !prev ||
        prev.rest ||
        prev.phraseEnd ||
        cur.at > prev.end + EPS ||
        (prev.ordinal !== cur.ordinal && !!part.measures[prev.ordinal]?.edge)
      )
    }
    const single = (e: Event | undefined) => e && !e.rest && e.pitches.length === 1
    let outlier = -1
    events.forEach((cur, i) => {
      const prev = events[i - 1]
      const next = events[i + 1]
      if (!single(cur) || !single(prev) || phraseStart(i)) return
      const p = cur.pitches[0]! - prev!.pitches[0]!
      if (Math.abs(p) <= LEAP) return
      const q = single(next) && !phraseStart(i + 1) ? next!.pitches[0]! - cur.pitches[0]! : 0
      if (Math.abs(q) > LEAP && Math.sign(q) !== Math.sign(p)) {
        outlier = i
        flag(cur.ordinal, {
          rule: 'octave-outlier',
          weight: 'high',
          part: part.name,
          detail: `${midiName(cur.pitches[0]!)} leaps ${Math.abs(p)} semitones from ${midiName(prev!.pitches[0]!)} and ${Math.abs(q)} back`,
        })
      } else if (outlier !== i - 1)
        flag(cur.ordinal, {
          rule: 'octave-jump',
          weight: 'low',
          part: part.name,
          detail: `${midiName(prev!.pitches[0]!)} to ${midiName(cur.pitches[0]!)}: ${Math.abs(p)} semitones in one line`,
        })
    })
  }
}

function minorSeconds(parts: Part[], flag: (ordinal: number, r: Reason) => void) {
  const notes = parts.flatMap((p) => p.notes).filter((n) => n.midi !== null && !n.grace)
  parts[0]?.measures.forEach((m, ordinal) => {
    const strong = [0]
    if (m.beats === 4 && m.beatType === 4) strong.push(2)
    if (m.beats === 6 && m.beatType === 8) strong.push(1.5)
    for (const beat of strong) {
      const t = m.start + beat
      const sounding = notes.filter((n) => n.at < t + EPS && n.at + n.dur > t + EPS)
      if (!sounding.length) continue
      const bass = Math.min(...sounding.map((n) => n.midi!))
      const held = sounding.filter((n) => n.at < t - EPS || n.tieStop || n.midi === bass)
      for (const n of sounding) {
        if (n.at < t - EPS || n.tieStop || n.midi === bass) continue
        const against = held.find((h) => [1, 13].includes(Math.abs(h.midi! - n.midi!)))
        if (!against) continue
        flag(ordinal, {
          rule: 'minor-second',
          weight: 'low',
          part: parts.find((p) => p.id === n.part)?.name ?? n.part,
          detail: `${n.name} on beat ${beat + 1} against ${against.at < t - EPS || against.tieStop ? 'held' : 'bass'} ${against.name}`,
        })
        break
      }
    }
  })
}

function ranges(doc: MusicDoc, measures: number, flag: (ordinal: number, r: Reason) => void) {
  const offset = new Map<string, number>()
  let bars = 0
  for (const s of doc.sections) {
    offset.set(s.id, bars)
    bars += s.bars.length
  }
  const approximate = bars === measures ? '' : ' (bar found by position; the import has other bars)'
  for (const issue of checkScore(doc)) {
    if (issue.code !== 'out-of-range' || !issue.section || !issue.bar) continue
    const track = doc.tracks.find((t) => t.id === issue.track)
    flag((offset.get(issue.section) ?? 0) + issue.bar - 1, {
      rule: 'range',
      weight: 'high',
      part: track?.name ?? issue.track ?? '',
      detail: `${midiName(Number(issue.value))} is outside the ${issue.preset ?? 'instrument'}'s range ${midiName(issue.min ?? 0)}-${midiName(issue.max ?? 0)}${approximate}`,
    })
  }
}

/** The plausibility of a MusicXML (`.musicxml`, `.xml`, `.mxl`) or `.gladmusic` score. */
export async function plausibility(bytes: Uint8Array, file: string): Promise<Plausibility> {
  let text: string
  let doc: MusicDoc
  if (file.endsWith('.gladmusic')) {
    doc = parseMusicFile(bytes)
    text = exportMusicXml(doc).text
  } else {
    text = await musicXmlText(bytes)
    doc = (await importMusicXml(text)).doc
  }
  const root = readXml(text)
  if (root.name !== 'score-partwise') throw new Error(`${file}: not a partwise MusicXML score`)
  const names = new Map(
    root.children
      .filter((c) => c.name === 'part-list')
      .flatMap((l) => children(l, 'score-part'))
      .map((p) => [p.attrs.id, value(p, 'part-name') || p.attrs.id]),
  )
  const flagged = new Map<number, Reason[]>()
  const seen = new Set<string>()
  const flag = (ordinal: number, r: Reason) => {
    const key = `${ordinal}|${r.rule}|${r.part}|${r.detail}`
    if (seen.has(key)) return
    seen.add(key)
    flagged.set(ordinal, [...(flagged.get(ordinal) ?? []), r])
  }
  const signs: Signs = { signed: 0, unsigned: [] }
  const parts = children(root, 'part').map((p) =>
    readPart(p, names.get(p.attrs.id ?? '') ?? p.attrs.id ?? '', signs, flag),
  )
  // a reader that wrote signs on fewer than half of the notes off the key wrote them only now
  // and then (a courtesy natural): an unsigned note then says nothing
  if (signs.signed >= signs.unsigned.length)
    for (const [ordinal, r] of signs.unsigned) flag(ordinal, r)
  const counts = parts.map((p) => p.measures.length)
  const fewest = Math.min(...counts)
  if (counts.some((c) => c !== fewest))
    flag(Math.max(0, fewest - 1), {
      rule: 'bar-count',
      weight: 'high',
      part: parts.map((p) => p.name).join(', '),
      detail: `the parts have ${counts.join(', ')} bars`,
    })
  for (const part of parts) {
    barLengths(part, flag)
    ties(part, flag)
    leaps(part, flag)
  }
  minorSeconds(parts, flag)
  ranges(doc, parts[0]?.measures.length ?? 0, flag)
  const labels = parts[0]?.measures.map((m) => m.label) ?? []
  const bars = [...flagged.entries()]
    .sort(([a], [b]) => a - b)
    .map(([ordinal, reasons]) => ({
      bar: labels[ordinal] ?? String(ordinal + 1),
      ordinal,
      reasons,
    }))
  const all = bars.flatMap((b) => b.reasons)
  return {
    parts: parts.map((p) => ({ id: p.id, name: p.name, bars: p.measures.length })),
    bars,
    high: all.filter((r) => r.weight === 'high').length,
    low: all.filter((r) => r.weight === 'low').length,
  }
}

if (import.meta.main) {
  const files = process.argv.slice(2)
  if (!files.length) {
    console.error('usage: bun scripts/plausibility.ts <score.musicxml|.mxl|.gladmusic>…')
    process.exit(2)
  }
  const out: Record<string, Plausibility | { error: string }> = {}
  for (const file of files) {
    try {
      out[file] = await plausibility(readFileSync(file), file)
    } catch (e) {
      out[file] = { error: e instanceof Error ? e.message : String(e) }
    }
  }
  console.log(JSON.stringify(out, null, 1))
}
