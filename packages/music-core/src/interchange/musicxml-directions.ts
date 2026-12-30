// SPDX-License-Identifier: Apache-2.0
/** Directions, harmony and key/time values shared by import and export. */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  DYNAMICS,
  DYNAMIC_LEVELS,
  isAccentDynamic,
  type Bar,
  type Dynamic,
  type NoteEvent,
  type TimeSig,
} from '../model'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'
import { type Lost, type Report } from './musicxml-notes'
import { OUR_PART } from './musicxml-parts'
import { ACCEL_WORDS, RESTORE_WORDS, RIT_WORDS, TEMPO_FACTOR } from './musicxml-tempo'

export const MAJOR_KEYS = [
  'Cb',
  'Gb',
  'Db',
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
]
export const MINOR_KEYS = [
  'Ab',
  'Eb',
  'Bb',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
  'G#',
  'D#',
  'A#',
]
/** The fifths a key moves when a part sounds `semitones` from where it is written. */
function concertShift(semitones: number): number {
  const shift = (((Math.round(semitones) * 7) % 12) + 12) % 12
  return shift > 6 ? shift - 12 : shift
}

/**
 * The fifths from a part's written key to its concert key: past seven accidentals the key is
 * the one that sounds the same, as the written key was chosen (Tracks › Written key).
 */
export function keyShift(written: number, semitones: number): number {
  const shift = concertShift(semitones)
  return Math.abs(written + shift) > 7 ? shift - 12 * Math.sign(shift) : shift
}
/** The key a `<key>` names, moved by `shift` fifths (a transposing part's concert key). */
export function readKey(node: Xml, report: Report, shift = 0): string {
  const fifths = number(node, 'fifths') + shift
  const mode = value(node, 'mode') || 'major'
  if (!child(node, 'fifths')) report('approximated', 'nontraditional key replaced by C major')
  if (mode !== 'major' && mode !== 'minor') report('approximated', `${mode} key mode as major`)
  const index = Math.max(0, Math.min(14, Math.round(fifths) + 7))
  if (index !== fifths + 7) report('approximated', 'key signature clamped to seven accidentals')
  return `${(mode === 'minor' ? MINOR_KEYS : MAJOR_KEYS)[index]} ${mode === 'minor' ? 'minor' : 'major'}`
}
export function readTime(node: Xml, report: Report): TimeSig {
  const beats = children(node, 'beats').reduce(
    (s, n) =>
      s +
      value(n)
        .split('+')
        .reduce((a, b) => a + Number(b), 0),
    0,
  )
  const types = children(node, 'beat-type').map((n) => Number(value(n)))
  const type = types[0] ?? 4
  if (!Number.isFinite(beats) || beats <= 0 || type <= 0)
    throw new Error('MusicXML: invalid time signature')
  if (types.some((n) => n !== type)) report('approximated', 'mixed-denominator meter simplified')
  if (beats <= 16 && [2, 4, 8].includes(type)) return [beats, type]
  const denominator = type < 4 ? 2 : type > 4 ? 8 : 4
  report('approximated', 'unsupported meter rounded to supported time signature')
  return [Math.max(1, Math.min(16, Math.round((beats * denominator) / type))), denominator]
}
/** One dynamic mark (docs/spec/music.md, MusicXML): kept, clamped, or undefined (dropped). */
function readDynamic(name: string, report: Report): Dynamic | undefined {
  if ((DYNAMICS as readonly string[]).includes(name)) return name as Dynamic
  const dyn = /^p{5,}$/.test(name)
    ? 'pppp'
    : /^f{5,}$/.test(name)
      ? 'ffff'
      : name === 'sfzp'
        ? 'sfp'
        : undefined
  if (dyn) report('approximated', `${name} as ${dyn}`)
  return dyn
}
/**
 * A `<dynamics>` element: its dynamic (the last one when there are several, reported)
 * and the words written with it as other-dynamics (parentheses are presentation). A
 * dynamic it cannot read goes to `lose` (Kept MusicXML elements); the earlier of two is not
 * kept, since written back it would take the event's dynamic on the next import.
 */
export function readDynamics(
  node: Xml | undefined,
  report: Report,
  lose: (mark: Xml, ...what: string[]) => void,
): { dyn?: Dynamic; words: string[] } {
  const out: { dyn?: Dynamic; words: string[] } = { words: [] }
  for (const mark of node?.children ?? []) {
    let dyn: Dynamic | undefined
    if (mark.name === 'other-dynamics') {
      const text = value(mark).replace(/\s+/g, ' ').trim()
      if (!text || /^[()[\]]+$/.test(text)) continue
      if ((DYNAMICS as readonly string[]).includes(text)) dyn = text as Dynamic
      else {
        out.words.push(text)
        continue
      }
    } else dyn = readDynamic(mark.name, report)
    if (!dyn) {
      lose(mark, `dynamic ${mark.name}`)
      continue
    }
    if (out.dyn && out.dyn !== dyn) report('approximated', 'simultaneous dyn marks; last used')
    out.dyn = dyn
  }
  return out
}
/** Nominal velocities of the levels, as score programs write `<sound dynamics>` (× 0.9). */
const NOMINAL: [string, number][] = [
  ['pppp', 8],
  ['ppp', 16],
  ['pp', 33],
  ['p', 49],
  ['mp', 64],
  ['mf', 80],
  ['f', 96],
  ['ff', 112],
  ['fff', 126],
  ['ffff', 127],
]
const NOMINAL_LEVELS = NOMINAL.map(([name, v]) => [v, DYNAMIC_LEVELS[name as 'p']] as const)
/** The level a `<sound dynamics>` plays at, through the nominal velocities (Played tempo). */
function soundLevel(dynamics: number): number {
  const v = dynamics * 0.9
  let [x0, y0] = [0, 0]
  for (const [x1, y1] of NOMINAL_LEVELS) {
    if (v <= x1)
      return Math.round((y0 + ((y1 - y0) * Math.max(0, v - x0)) / (x1 - x0)) * 1000) / 1000
    ;[x0, y0] = [x1, y1]
  }
  return y0
}
/** The `<sound dynamics>` that reads back as `level` (export). */
export function soundDynamics(level: number): number {
  let [x0, y0] = [0, 0]
  for (const [x1, y1] of NOMINAL_LEVELS) {
    if (level <= y1) return +((x0 + ((x1 - x0) * (level - y0)) / (y1 - y0)) / 0.9).toFixed(4)
    ;[x0, y0] = [x1, y1]
  }
  return +(x0 / 0.9).toFixed(4)
}
/** Whether a `<sound dynamics>` value agrees with the written dynamic. */
function soundAgrees(dyn: Dynamic, dynamics: number): boolean {
  const velocity = dynamics * 0.9
  if (isAccentDynamic(dyn)) return velocity > 80
  const i = NOMINAL.findIndex(([name]) => name === dyn)
  const below = NOMINAL[i - 1]?.[1] ?? -Infinity
  const above = NOMINAL[i + 1]?.[1] ?? Infinity
  return velocity > below && velocity < above
}
/** Accidentals written as words (plain or Bravura's glyphs) and their alteration. */
const ACCIDENTAL_WORDS: Record<string, number> = {
  '♮': 0,
  '♯': 1,
  '♭': -1,
  '\ue260': -1,
  '\ue261': 0,
  '\ue262': 1,
  '\ue263': 2,
  '\ue264': -2,
}
const CRESC = /\b(?:cresc(?:endo)?|dim(?:in(?:uendo)?)?|decresc(?:endo)?)\b\.?/i
export type DirectionMarks = Pick<
  NoteEvent,
  | 'dyn'
  | 'hairpin'
  | 'pedal'
  | 'hairpinText'
  | 'tech'
  | 'ottava'
  | 'words'
  | 'rehearsal'
  | 'soundLevel'
> & {
  /** an accidental written as words: the ornament's (import only) */
  ornAcc?: number
}
export interface DirectionMark {
  at: number
  staff: string
  marks: DirectionMarks
  report: Report
  voice: string
  skipGrace: number
  /** the level the part's staves without dynamics take from it (`<sound dynamics>`) */
  heard?: number
  /** the `<direction>` and, per mark, the direction type it came from, kept if it is lost */
  node?: Xml
  sources?: Partial<Record<keyof DirectionMarks, Xml[]>>
}
export interface DirectionResult {
  marks: DirectionMark[]
  /** what the model does not hold: a direction type's path, or a `<sound>` of its own */
  lost: Lost[]
  tempo?: number
  ramp?: 'rit' | 'accel'
  /** how much slower or faster, where the file says so */
  rampFactor?: number
  restore?: 'a tempo' | 'tempo I'
  /** a rit. or accel. with a `<sound tempo>`: only shown, the tempo set where it does not play */
  shown?: true
  /** the level of its `<sound dynamics>` */
  heard?: number
  fields: Partial<Bar>
  /** the number of the dashes that start with the words, and of those that stop here */
  dashesStart?: string
  dashesStop?: string
  /** the jump's words say "al Fine": the import checks for its Fine bar */
  alFine?: true
  staff?: string
  /** the rit. or accel. as written */
  rampWords?: string
  /** `<sound damper-pedal>`: the pedal when no pedal mark is written with it */
  pedal?: 'down' | 'up'
}
/**
 * Two marks of one kind on one event: a hairpin that starts there also ends the one
 * before, so a start wins over an end without loss. Undefined: a real collision.
 */
export function mergeMark<T>(key: string, before: T | undefined, next: T): T | undefined {
  if (before === undefined || before === next) return next
  if (key === 'words') return [...(before as string[]), ...(next as string[])] as T
  if (key === 'rehearsal') return `${before} ${next}` as T
  if (key === 'hairpin' && (before === 'end' || next === 'end'))
    return (before === 'end' ? next : before) as T
  // a lift then a press at one event is a pedal change; otherwise the later state holds
  if (key === 'pedal')
    return (next === 'down' && (before === 'up' || before === 'change') ? 'change' : next) as T
  return undefined
}

/** The words one event can hold (the file's limit, eight), the rest reported dropped. */
export function keptWords(words: string[], report: Report): string[] {
  if (words.length <= MAX_WORDS) return words
  report('dropped', `expression words beyond ${MAX_WORDS} at one note`)
  return words.slice(0, MAX_WORDS)
}
const MAX_WORDS = 8

/** `ours`: the direction's part is one our export wrote (`OUR_PART`). */
export function readDirection(
  node: Xml,
  at: number,
  report: Report,
  ours = false,
): DirectionResult {
  const result: DirectionResult = {
    marks: [],
    lost: [],
    fields: {},
    staff: value(node, 'staff') || '1',
  }
  const marks: DirectionMark['marks'] = {}
  const sources: NonNullable<DirectionMark['sources']> = {}
  let path: Xml[] = []
  const lose = (...what: string[]) => result.lost.push({ path, what })
  const set = <K extends keyof typeof marks>(key: K, v: NonNullable<(typeof marks)[K]>) => {
    const merged = mergeMark(key, marks[key], v)
    // the loser of a collision inside one direction is not kept: written back as a direction
    // of its own it would collide on the next import instead (Kept elements)
    if (merged === undefined) {
      report('approximated', `simultaneous ${key} marks; last used`)
      if (key === 'hairpin') delete marks.hairpinText
    }
    marks[key] =
      key === 'words' ? (keptWords((merged ?? v) as string[], report) as typeof v) : (merged ?? v)
    sources[key] = path
  }
  const types = children(node, 'direction-type').flatMap((t) => t.children.map((m) => [t, m]))
  const starts = types.find(([, m]) => m!.name === 'dashes' && m!.attrs.type === 'start')
  if (starts) result.dashesStart = starts[1]!.attrs.number ?? '1'
  // our export writes a rit. or accel. that is only shown with the tempo playing there
  const shown = ours && children(node, 'sound').some((s) => s.attrs.tempo !== undefined)
  let rampWords: string | undefined
  let rampFactor = 0
  for (const [type, mark] of types as [Xml, Xml][]) {
    path = [type, mark]
    if (mark.name === 'dynamics') {
      const read = readDynamics(mark, report, (m, ...what) =>
        result.lost.push({ path: [type, mark, m], what }),
      )
      if (read.dyn) set('dyn', read.dyn)
      if (read.words.length) set('words', read.words)
    } else if (mark.name === 'wedge') {
      const t = mark.attrs.type
      if (mark.attrs.niente === 'yes')
        report('approximated', 'niente hairpin uses the nearest supported dynamic level')
      if (t === 'crescendo' || t === 'diminuendo' || t === 'stop')
        set('hairpin', t === 'stop' ? 'end' : t === 'crescendo' ? 'cresc' : 'dim')
      else if (t !== 'continue') lose(`wedge ${t}`)
    } else if (mark.name === 'pedal') {
      const t = mark.attrs.type
      if (['start', 'resume', 'sostenuto', 'stop', 'discontinue', 'change'].includes(t ?? '')) {
        set(
          'pedal',
          t === 'stop' || t === 'discontinue' ? 'up' : t === 'change' ? 'change' : 'down',
        )
        if (t === 'sostenuto') report('approximated', 'sostenuto as sustain pedal')
      } else if (t !== 'continue') lose(`pedal ${t}`)
    } else if (mark.name === 'segno' || mark.name === 'coda') result.fields[mark.name] = true
    else if (mark.name === 'words') {
      const words = value(mark).replace(/\s+/g, ' ').trim()
      if (!words) continue
      if ((RIT_WORDS.test(words) || ACCEL_WORDS.test(words)) && shown) {
        result.shown = true
        set('words', [words])
      } else if (RIT_WORDS.test(words)) {
        result.ramp = 'rit'
        rampFactor = Number(mark.attrs[TEMPO_FACTOR])
        rampWords = words
      } else if (ACCEL_WORDS.test(words)) {
        result.ramp = 'accel'
        rampFactor = Number(mark.attrs[TEMPO_FACTOR])
        rampWords = words
      } else if (RESTORE_WORDS.test(words)) {
        result.restore = /^a/i.test(words) ? 'a tempo' : 'tempo I'
        set('words', [words])
      } else if (CRESC.test(words)) {
        const word = words.match(CRESC)![0]
        const kind = /^cresc/i.test(word) ? 'cresc' : 'dim'
        set('hairpin', kind)
        marks.hairpinText = {
          text: cutText(words, 40),
          ...(starts ? { dashes: true as const } : {}),
        }
        sources.hairpinText = path
      } else if (/\bpizz(?:\.|icato\b)?/i.test(words)) set('tech', 'pizz')
      else if (/^arco\b/i.test(words)) set('tech', 'arco')
      else if (words in ACCIDENTAL_WORDS) {
        marks.ornAcc = ACCIDENTAL_WORDS[words]
        sources.ornAcc = path
      } else if (/D\.?\s*[CS]\.?/i.test(words)) {
        result.fields.jump = /D\.?\s*C/i.test(words) ? 'dc' : 'ds'
        if (/fine/i.test(words)) result.alFine = true
      } else if (/^fine\.?$/i.test(words)) result.fields.fine = true
      else if (/^to\s+coda\.?$/i.test(words)) result.fields.toCoda = true
      else set('words', [cutText(words, 120)])
    } else if (mark.name === 'rehearsal') {
      const text = value(mark).replace(/\s+/g, ' ').trim()
      if (text) set('rehearsal', cutText(text, 20))
    } else if (mark.name === 'octave-shift') {
      const t = mark.attrs.type
      const size = Number(mark.attrs.size ?? 8)
      if (t === 'stop') set('ottava', 'end')
      else if ((t === 'down' || t === 'up') && (size === 8 || size === 15))
        set('ottava', t === 'down' ? (size === 8 ? '8va' : '15ma') : size === 8 ? '8vb' : '15mb')
      else if (t !== 'continue') lose(`octave-shift ${t} ${size}`)
    } else if (mark.name === 'dashes') {
      // dashes extend a text crescendo (or a rit.); they are drawn with it
      if (mark.attrs.type === 'stop') result.dashesStop = mark.attrs.number ?? '1'
    } else if (mark.name === 'other-direction' && value(mark) === OUR_PART) {
      // read with the part (`isOurPart`)
    } else if (mark.name === 'other-direction' && /^gladoffice:ramp:/.test(value(mark))) {
      const [, , bpm, bars, at] = value(mark).split(':')
      result.fields.ramp = { bpm: Number(bpm), bars: Number(bars) }
      if (at !== undefined) result.fields.ramp.at = Number(at)
    } else if (mark.name === 'metronome') {
      // the text may say more than its number, such as "c. 72" or "72-76"
      const text = value(mark, 'per-minute')
      const bpm = Number(/\d+(?:\.\d+)?/.exec(text)?.[0] ?? 0)
      if (bpm > 0 && Number(text) !== bpm) report('approximated', `tempo "${text}" read as ${bpm}`)
      const base = {
        whole: 1,
        half: 2,
        quarter: 4,
        eighth: 8,
        '16th': 16,
        '32nd': 32,
        '64th': 64,
      }[value(mark, 'beat-unit')]
      if (bpm > 0 && base)
        result.tempo = ((bpm * 4) / base) * (2 - 2 ** -children(mark, 'beat-unit-dot').length)
      else lose('unsupported metronome relation')
    } else lose(mark.name)
  }
  for (const sound of [...children(node, 'sound')])
    readSound(sound, result, report, marks.dyn ?? null)
  if (result.pedal && !marks.pedal) marks.pedal = result.pedal
  if (result.heard !== undefined && !marks.dyn) marks.soundLevel = result.heard
  // the other staves take the written level, so both hands play alike; an accent changes none
  const heard = marks.dyn
    ? isAccentDynamic(marks.dyn)
      ? undefined
      : result.heard !== undefined
        ? DYNAMIC_LEVELS[marks.dyn as 'p']
        : undefined
    : result.heard
  if (rampWords) result.rampWords = rampWords
  if (rampFactor > 0) result.rampFactor = rampFactor
  if (Object.keys(marks).length)
    result.marks.push({
      at,
      staff: value(node, 'staff') || '1',
      voice: value(node, 'voice'),
      skipGrace: 0,
      marks,
      report,
      ...(heard === undefined ? {} : { heard }),
      node,
      sources,
    })
  if (result.fields.ramp) delete result.ramp
  return result
}
/**
 * A `<sound>`: tempo and navigation; `dynamics` is the source program's playback hint,
 * compared with the written dynamic (`written`: its direction's; null: none written;
 * undefined: a sound outside a direction).
 */
export function readSound(
  sound: Xml,
  result: DirectionResult,
  report: Report,
  written?: Dynamic | null,
): void {
  // what it cannot read is kept as a `<sound>` of its own (Kept MusicXML elements)
  const attrs: Record<string, string> = {}
  const what: string[] = []
  const lose = (key: string, v: string, text: string) => {
    attrs[key] = v
    what.push(text)
  }
  for (const [key, v] of Object.entries(sound.attrs)) {
    if (key === 'dynamics') {
      // the model plays it (`soundLevel`), so it is not kept
      const dynamics = Number(v)
      if (!(dynamics >= 0)) report('dropped', `sound dynamics ${v}`)
      else result.heard = soundLevel(dynamics)
      if (written && dynamics >= 0 && !soundAgrees(written, dynamics))
        report('dropped', `sound dynamics ${v} disagrees with ${written}`)
      continue
    }
    if (key === 'pizzicato') continue
    if (key === 'damper-pedal') {
      // the sustain pedal as a playback setting: yes, no or a depth 0-100
      result.pedal = v === 'no' || Number(v) === 0 ? 'up' : 'down'
      continue
    }
    if (key === 'tempo') {
      const bpm = Number(v)
      if (!(bpm >= 1 && bpm <= 1000))
        throw new Error('MusicXML: tempo must be between 1 and 1000 BPM')
      result.tempo = bpm
    } else if (key === 'dacapo') {
      if (v === 'yes') result.fields.jump = 'dc'
    } else if (key === 'dalsegno') result.fields.jump = 'ds'
    else if (key === 'fine') result.fields.fine = true
    else if (key === 'tocoda') result.fields.toCoda = true
    else if (key === 'segno') result.fields.segno = true
    else if (key === 'coda') result.fields.coda = true
    else if (!['divisions'].includes(key)) lose(key, v, `sound ${key}`)
  }
  const kept = sound.children.filter((n) => n.name !== 'offset')
  what.push(...kept.map((n) => `sound ${n.name}`))
  if (what.length) result.lost.push({ path: [{ ...sound, attrs, children: kept }], what })
}

const KINDS: Record<string, string> = {
  major: '',
  minor: 'm',
  augmented: 'aug',
  diminished: 'dim',
  dominant: '7',
  'major-seventh': 'maj7',
  'minor-seventh': 'm7',
  'diminished-seventh': 'dim7',
  'augmented-seventh': 'aug7',
  'half-diminished': 'm7b5',
  'major-minor': 'mMaj7',
  'major-sixth': '6',
  'minor-sixth': 'm6',
  'dominant-ninth': '9',
  'major-ninth': 'maj9',
  'minor-ninth': 'm9',
  'dominant-11th': '11',
  'major-11th': 'maj11',
  'minor-11th': 'm11',
  'dominant-13th': '13',
  'major-13th': 'maj13',
  'minor-13th': 'm13',
  'suspended-second': 'sus2',
  'suspended-fourth': 'sus4',
  power: '5',
  none: 'N.C.',
}
export function readHarmony(node: Xml, report: Report): string | undefined {
  const root = child(node, 'root'),
    kind = child(node, 'kind')
  const accidental = (n: number) =>
    n > 0 ? '#'.repeat(Math.min(2, n)) : 'b'.repeat(Math.min(2, -n))
  if (value(kind) === 'none') return 'N.C.'
  if (!root) {
    report('dropped', 'harmony without a root')
    return
  }
  let suffix = KINDS[value(kind)]
  if (value(kind) === 'other' && kind?.attrs.text !== undefined) suffix = kind.attrs.text
  if (suffix === undefined) {
    report('approximated', `unsupported harmony kind ${value(kind)} as major`)
    suffix = ''
  }
  let symbol = value(root, 'root-step') + accidental(number(root, 'root-alter')) + suffix
  for (const d of children(node, 'degree')) {
    const n = number(d, 'degree-value'),
      alter = number(d, 'degree-alter'),
      type = value(d, 'degree-type')
    symbol +=
      type === 'subtract'
        ? `no${n}`
        : `${alter ? accidental(alter) : type === 'add' ? 'add' : ''}${n}`
  }
  const bass = child(node, 'bass')
  if (bass) symbol += '/' + value(bass, 'bass-step') + accidental(number(bass, 'bass-alter'))
  for (const n of node.children)
    if (!['root', 'kind', 'bass', 'degree', 'offset', 'staff', 'frame'].includes(n.name))
      report('dropped', `harmony ${n.name}`)
  if (child(node, 'frame')) report('dropped', 'harmony fingering frame')
  if (descendants(node, 'inversion').length) report('dropped', 'harmony inversion')
  return symbol
}
