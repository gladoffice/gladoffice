// SPDX-License-Identifier: Apache-2.0
/** Directions, harmony and key/time values shared by import and export. */
import { DYNAMICS, type Bar, type Dynamic, type NoteEvent, type TimeSig } from '../model'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'
import { type Report } from './musicxml-notes'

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
export function readKey(node: Xml, report: Report): string {
  const fifths = number(node, 'fifths')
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
export function readDynamic(name: string, report: Report): Dynamic {
  if ((DYNAMICS as readonly string[]).includes(name)) return name as Dynamic
  const dyn = /^p{3,}$/.test(name) ? 'pp' : /^f{3,}$/.test(name) ? 'ff' : name === 'fp' ? 'p' : 'f'
  report('approximated', `${name} as ${dyn}`)
  return dyn
}
export interface DirectionMark {
  at: number
  staff: string
  marks: Pick<NoteEvent, 'dyn' | 'hairpin' | 'pedal'>
  report: Report
  voice: string
  skipGrace: number
}
export interface DirectionResult {
  marks: DirectionMark[]
  tempo?: number
  ramp?: 'rit' | 'accel'
  fields: Partial<Bar>
}
/**
 * Two marks of one kind on one event: a hairpin that starts there also ends the one
 * before, so a start wins over an end without loss. Undefined: a real collision.
 */
export function mergeMark<T>(key: string, before: T | undefined, next: T): T | undefined {
  if (before === undefined || before === next) return next
  if (key === 'hairpin' && (before === 'end' || next === 'end'))
    return (before === 'end' ? next : before) as T
  return undefined
}

export function readDirection(node: Xml, at: number, report: Report): DirectionResult {
  const result: DirectionResult = { marks: [], fields: {} }
  const marks: DirectionMark['marks'] = {}
  const set = <K extends keyof typeof marks>(key: K, v: NonNullable<(typeof marks)[K]>) => {
    const merged = mergeMark(key, marks[key], v)
    if (merged === undefined) report('approximated', `simultaneous ${key} marks; last used`)
    marks[key] = merged ?? v
  }
  for (const type of children(node, 'direction-type'))
    for (const mark of type.children) {
      if (mark.name === 'dynamics')
        for (const dynamic of mark.children) {
          set('dyn', readDynamic(dynamic.name, report))
        }
      else if (mark.name === 'wedge') {
        const t = mark.attrs.type
        if (mark.attrs.niente === 'yes')
          report('approximated', 'niente hairpin uses the nearest supported dynamic level')
        if (t === 'crescendo' || t === 'diminuendo' || t === 'stop')
          set('hairpin', t === 'stop' ? 'end' : t === 'crescendo' ? 'cresc' : 'dim')
        else if (t !== 'continue') report('dropped', `wedge ${t}`)
      } else if (mark.name === 'pedal') {
        const t = mark.attrs.type
        if (['start', 'resume', 'sostenuto', 'stop', 'discontinue', 'change'].includes(t ?? '')) {
          set(
            'pedal',
            t === 'stop' || t === 'discontinue' ? 'up' : t === 'change' ? 'change' : 'down',
          )
          if (t === 'sostenuto') report('approximated', 'sostenuto as sustain pedal')
        } else if (t !== 'continue') report('dropped', `pedal ${t}`)
      } else if (mark.name === 'segno' || mark.name === 'coda') result.fields[mark.name] = true
      else if (mark.name === 'words') {
        const words = value(mark).replace(/\s+/g, ' ').trim()
        if (/^(rit(?:ardando)?|rall(?:entando)?)\.?$/i.test(words)) result.ramp = 'rit'
        else if (/^accel(?:erando)?\.?$/i.test(words)) result.ramp = 'accel'
        else if (/^cresc(?:endo)?\.?$/i.test(words)) {
          set('hairpin', 'cresc')
          report('approximated', `text ${words} as a crescendo hairpin`)
        } else if (/^(?:dim(?:inuendo)?|decresc(?:endo)?)\.?$/i.test(words)) {
          set('hairpin', 'dim')
          report('approximated', `text ${words} as a diminuendo hairpin`)
        } else if (/D\.?\s*C\.?/i.test(words)) {
          result.fields.jump = 'dc'
          if (/fine/i.test(words)) report('dropped', 'al Fine text; requires a separate Fine mark')
        } else if (/D\.?\s*S\.?/i.test(words)) result.fields.jump = 'ds'
        else if (/^fine\.?$/i.test(words)) result.fields.fine = true
        else if (/^to\s+coda\.?$/i.test(words)) result.fields.toCoda = true
        else if (words) report('dropped', `words: ${words}`)
      } else if (mark.name === 'other-direction' && /^gladoffice:ramp:/.test(value(mark))) {
        const [, , bpm, bars] = value(mark).split(':')
        result.fields.ramp = { bpm: Number(bpm), bars: Number(bars) }
      } else if (mark.name === 'metronome') {
        const bpm = number(mark, 'per-minute')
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
        else report('dropped', 'unsupported metronome relation')
      } else report('dropped', mark.name)
    }
  for (const sound of [...children(node, 'sound')]) readSound(sound, result, report)
  if (Object.keys(marks).length)
    result.marks.push({
      at,
      staff: value(node, 'staff') || '1',
      voice: value(node, 'voice'),
      skipGrace: 0,
      marks,
      report,
    })
  if (result.fields.ramp) delete result.ramp
  return result
}
export function readSound(sound: Xml, result: DirectionResult, report: Report): void {
  for (const [key, v] of Object.entries(sound.attrs)) {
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
    else if (!['divisions'].includes(key)) report('dropped', `sound ${key}`)
  }
  for (const n of sound.children) if (n.name !== 'offset') report('dropped', `sound ${n.name}`)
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
  const bass = child(node, 'bass')
  if (bass) symbol += '/' + value(bass, 'bass-step') + accidental(number(bass, 'bass-alter'))
  for (const d of children(node, 'degree')) {
    const n = number(d, 'degree-value'),
      alter = number(d, 'degree-alter'),
      type = value(d, 'degree-type')
    symbol +=
      type === 'subtract'
        ? `no${n}`
        : `${alter ? accidental(alter) : type === 'add' ? 'add' : ''}${n}`
  }
  for (const n of node.children)
    if (!['root', 'kind', 'bass', 'degree', 'offset', 'staff', 'frame'].includes(n.name))
      report('dropped', `harmony ${n.name}`)
  if (child(node, 'frame')) report('dropped', 'harmony fingering frame')
  if (descendants(node, 'inversion').length) report('dropped', 'harmony inversion')
  return symbol
}
