// SPDX-License-Identifier: Apache-2.0
/**
 * ABC 2.1 keys, meters, lengths and tempos (docs/spec/music.md, Interchange › ABC): the
 * small field grammars shared by the importer and the exporter.
 */
import type { TimeSig, TrackClef } from '../model'
import type { ReportFn, Voice, VoiceBar } from './abc-read-types'
import { MAJOR_KEYS, MINOR_KEYS } from './musicxml-directions'

/** C D E F G A B as letter numbers 0-6, and their natural pitch classes. */
export const LETTERS = 'CDEFGAB'
export const NATURAL = [0, 2, 4, 5, 7, 9, 11]
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6] // F C G D A E B
const LETTER_FIFTHS = [0, 2, 4, -1, 1, 3, 5] // C D E F G A B on the circle of fifths
/** Sharps (positive) or flats of each mode relative to its tonic's major key. */
const MODES: Record<string, number> = {
  maj: 0,
  ion: 0,
  mix: -1,
  dor: -2,
  aeo: -3,
  min: -3,
  m: -3,
  phr: -4,
  loc: -5,
  lyd: 1,
}
const MODE_NAMES: Record<string, string> = {
  mix: 'mixolydian',
  dor: 'dorian',
  phr: 'phrygian',
  loc: 'locrian',
  lyd: 'lydian',
}

export interface AbcKey {
  /** our key: "D major", "B minor" */
  key: string
  /** the signature's alteration of each letter 0-6 */
  alts: number[]
  /** what could not be kept exactly, for the report */
  notes: string[]
}

/** The alteration a signature of `fifths` gives each letter. */
function signatureAlts(fifths: number): number[] {
  const alts = [0, 0, 0, 0, 0, 0, 0]
  const order = fifths >= 0 ? SHARP_ORDER : [...SHARP_ORDER].reverse()
  for (let i = 0; i < Math.abs(fifths); i++) alts[order[i % 7]!]! += Math.sign(fifths)
  return alts
}

/** A key name of ours for a signature, in the major or the minor family. */
function keyFor(fifths: number, minor: boolean): string {
  const index = Math.max(-7, Math.min(7, fifths)) + 7
  return minor ? `${MINOR_KEYS[index]} minor` : `${MAJOR_KEYS[index]} major`
}

/**
 * A K: field's key part (ABC 2.1 §3.1.14): tonic, mode, explicit accidentals; clef words
 * are presentation. Undefined when it names no key (only a clef), so the key holds.
 */
export function parseAbcKey(text: string): AbcKey | undefined {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const notes: string[] = []
  let alts: number[] | undefined
  let key = 'C major'
  let i = 0
  const first = words[0]
  if (!first || /^none$/i.test(first)) {
    alts = signatureAlts(0)
    if (first) i = 1
  } else if (first === 'HP' || first === 'Hp') {
    // highland pipes: HP has no signature, Hp writes F# and C# (as D major)
    alts = signatureAlts(first === 'Hp' ? 2 : 0)
    key = first === 'Hp' ? 'D major' : 'C major'
    i = 1
  } else {
    const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(first)
    if (match && !first.includes('=')) {
      const letter = LETTERS.indexOf(match[1]!.toUpperCase())
      const alt = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
      let modeText = match[3]!
      i = 1
      if (!modeText && words[1] && /^[a-z]+$/i.test(words[1]) && modeOf(words[1]) !== undefined) {
        modeText = words[1]
        i = 2
      }
      const mode = modeText ? modeOf(modeText) : 'maj'
      if (mode === undefined) return undefined
      const fifths = LETTER_FIFTHS[letter]! + 7 * alt + MODES[mode]!
      const minor = ['min', 'm', 'aeo', 'dor', 'phr', 'loc'].includes(mode)
      alts = signatureAlts(fifths)
      key = keyFor(fifths, minor)
      if (Math.abs(fifths) > 7)
        notes.push(`key signature of ${Math.abs(fifths)} accidentals written as ${key}`)
      if (MODE_NAMES[mode])
        notes.push(
          `${match[1]!.toUpperCase()}${match[2]} ${MODE_NAMES[mode]} mode written as ${key}`,
        )
    } else if (!/^[_^=]/.test(first)) return undefined
  }
  // explicit accidentals: "exp" replaces the signature, otherwise they modify it
  let explicit = false
  for (; i < words.length; i++) {
    const word = words[i]!
    if (/^exp$/i.test(word)) {
      alts = [0, 0, 0, 0, 0, 0, 0]
      explicit = true
      continue
    }
    const acc = /^(\^\^|\^|__|_|=)([A-Ga-g])$/.exec(word)
    if (!acc) continue
    alts ??= signatureAlts(0)
    alts[LETTERS.indexOf(acc[2]!.toUpperCase())] = { '^^': 2, '^': 1, __: -2, _: -1, '=': 0 }[
      acc[1]!
    ]!
    explicit = true
  }
  if (!alts) return undefined
  if (explicit) notes.push(`key signature with explicit accidentals written as ${key}`)
  return { key, alts, notes }
}

function modeOf(text: string): string | undefined {
  const lower = text.toLowerCase()
  if (lower === 'm') return 'm'
  const three = lower.slice(0, 3)
  return three in MODES && three !== 'm' ? three : undefined
}

/**
 * The clef a K: or V: field names, when a track can have it: `clef=bass` or the bare word
 * (docs/spec/music.md, Tracks › Clef). Names and quoted text are not read as clefs.
 */
export function abcClef(text: string): TrackClef | undefined {
  const plain = text
    .replace(/\b(?:name|nm|subname|sname|snm)\s*=\s*(?:"[^"]*"|\S+)/gi, ' ')
    .replace(/"[^"]*"/g, ' ')
  const match = /(?:^|\s)(?:clef\s*=\s*)?(treble|bass|alto|tenor)(?=\s|$)/i.exec(plain)
  return match ? (match[1]!.toLowerCase() as TrackClef) : undefined
}

const itemsIn = (bar: VoiceBar) => bar.layers.reduce((n, layer) => n + layer.length, 0)
/** A clef a voice's field names: its own before its first note, else a change from here on. */
export function changeClef(v: Voice, clef: TrackClef | undefined): void {
  if (!clef) return
  const items = itemsIn(v.cur)
  if (items) v.nextClef = { clef, items: v.nextClef?.items ?? items }
  else if (v.bars.length) v.cur.clef = clef
  else v.clef = clef
}
/** A clef named inside the bar `closed` starts the voice's next one. */
export function startClef(v: Voice, closed: VoiceBar, report: ReportFn): void {
  if (!v.nextClef) return
  if (itemsIn(closed) > v.nextClef.items)
    report('approximated', 'clef change inside a bar shown from the next bar', v)
  v.cur.clef = v.nextClef.clef
  delete v.nextClef
}

/** Clef and transposition words of a K: or V: field that would move pitches. */
export function transposition(text: string): string | undefined {
  const match = /\b(transpose|octave)\s*=\s*(-?\d+)/i.exec(text)
  return match && Number(match[2]) !== 0 ? `${match[1]}=${match[2]}` : undefined
}

interface AbcMeter {
  /** undefined: free meter */
  timeSig?: TimeSig
  note?: string
}

/** An M: field: "6/8", "C", "C|", "2+3+2/8", "none" (ABC 2.1 §3.1.6). */
export function parseAbcMeter(text: string): AbcMeter | undefined {
  const t = text.trim()
  if (!t || /^none$/i.test(t)) return {}
  if (t === 'C') return { timeSig: [4, 4] }
  if (t === 'C|') return { timeSig: [2, 2] }
  const match = /^\(?([\d+\s]+)\)?\s*\/\s*(\d+)$/.exec(t)
  if (!match) return undefined
  const parts = match[1]!.split('+').map((p) => Number(p.trim()))
  if (parts.some((p) => !Number.isInteger(p) || p < 1)) return undefined
  const sum = parts.reduce((a, b) => a + b, 0)
  let upper = sum
  let lower = Number(match[2])
  if (!Number.isSafeInteger(lower) || lower < 1) return undefined
  const notes: string[] = []
  // only 2, 4 and 8 are lower numbers of ours: rewrite exactly where possible
  while (lower > 8 && upper % 2 === 0) {
    upper /= 2
    lower /= 2
  }
  while (lower < 2) {
    upper *= 2
    lower *= 2
  }
  if (![2, 4, 8].includes(lower) || upper > 32) return undefined
  if (parts.length > 1) notes.push(`additive meter ${t} written as ${upper}/${lower}`)
  else if (upper !== sum || lower !== Number(match[2]))
    notes.push(`time signature ${t} written as ${upper}/${lower}`)
  return { timeSig: [upper, lower], ...(notes.length ? { note: notes.join('; ') } : {}) }
}

/** A fraction "1/8", "3/8", "1" as a number of whole notes. */
export function parseFraction(text: string): number | undefined {
  const match = /^\s*(\d+)\s*(?:\/\s*(\d+))?\s*$/.exec(text)
  if (!match) return undefined
  const value = Number(match[1]) / Number(match[2] ?? 1)
  return value > 0 && Number.isFinite(value) ? value : undefined
}

/** The default unit note length for a meter (ABC 2.1 §3.1.7): 1/16 below 3/4, else 1/8. */
export const defaultUnit = (timeSig: TimeSig | undefined) =>
  timeSig && timeSig[0] / timeSig[1] < 0.75 ? 1 / 16 : 1 / 8

interface AbcTempo {
  /** quarter notes per minute */
  bpm?: number
  text?: string
}

/** A Q: field: `"Allegro" 1/4=120`, `3/8=60`, `1/4 1/4=40`, legacy `120` (unit notes). */
export function parseAbcTempo(field: string, unit: number): AbcTempo | undefined {
  const texts: string[] = []
  const rest = field.replace(/"([^"]*)"/g, (_, t: string) => {
    if (t.trim()) texts.push(t.trim())
    return ' '
  })
  const out: AbcTempo = texts.length ? { text: texts.join(' ') } : {}
  const t = rest.trim()
  if (!t) return texts.length ? out : undefined
  const eq = /^(.*)=\s*(\d+(?:\.\d+)?)$/.exec(t)
  if (eq) {
    const beats = eq[1]!.trim()
    let total = 0
    for (const part of beats ? beats.split(/\s+/) : ['1/4']) {
      const value = parseFraction(part)
      if (value === undefined) return undefined
      total += value
    }
    out.bpm = Number(eq[2]) * total * 4
    return out
  }
  if (/^\d+(?:\.\d+)?$/.test(t)) {
    out.bpm = Number(t) * unit * 4
    return out
  }
  return undefined
}

/** A length in units as ABC writes it: "", "2", "3/2", "/", "/4". */
export function lengthText(units: number): string {
  for (let den = 1; den <= 64; den *= 2) {
    const num = units * den
    if (Math.abs(num - Math.round(num)) < 1e-9) {
      const n = Math.round(num)
      if (den === 1) return n === 1 ? '' : String(n)
      if (n === 1) return den === 2 ? '/' : `/${den}`
      return `${n}/${den}`
    }
  }
  throw new Error(`ABC: length ${units} cannot be written`)
}
