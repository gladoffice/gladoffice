// SPDX-License-Identifier: Apache-2.0
/** Note decoding and mechanical voice/grid normalization. */
import {
  ARTICULATIONS,
  DURATION_BASES,
  durationTicks,
  durationFor,
  fillTicks,
  validDuration,
  timeVoice,
  type Duration,
  type NoteEvent,
  type Tuplet,
} from '../model'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'
import { readDynamic } from './musicxml-directions'

export type Report = (kind: 'dropped' | 'approximated', what: string) => void
export const TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
export const typeBase = (name: string) => DURATION_BASES[TYPES.indexOf(name)]
export interface RawNote {
  event: NoteEvent
  start: number
  ticks: number
  ratio?: Tuplet
  stop?: boolean
  nested?: boolean
  /** the pitches whose tie starts here */
  tied: number[]
}
export const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
const stepPitch: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

export function readNote(
  node: Xml,
  divisions: number,
  transpose: number,
  report: Report,
  measureTicks: number,
): RawNote {
  const grace = child(node, 'grace')
  const rest = child(node, 'rest')
  const pitch = child(node, 'pitch')
  let midi: number | null = null
  if (pitch) {
    const step = stepPitch[value(pitch, 'step')]
    if (step === undefined) throw new Error('MusicXML: pitch requires a valid step')
    const raw = (number(pitch, 'octave') + 1) * 12 + step + number(pitch, 'alter') + transpose
    midi = Math.max(0, Math.min(127, Math.round(raw)))
    if (midi !== raw)
      report('approximated', 'microtonal or out-of-range pitch rounded to MIDI 0–127')
  } else if (!rest) {
    report(
      'dropped',
      child(node, 'unpitched')
        ? 'unpitched percussion replaced by rest'
        : 'note without pitch replaced by rest',
    )
  }
  if (child(node, 'cue')) report('approximated', 'cue note retained as an ordinary note')
  for (const attr of ['attack', 'release', 'end-dynamics', 'pizzicato'])
    if (node.attrs[attr] !== undefined) report('dropped', `note ${attr}`)
  const base = typeBase(value(node, 'type'))
  if (value(node, 'type') && !base)
    report('approximated', `unsupported note type ${value(node, 'type')} converted from duration`)
  const dots = children(node, 'dot').length
  let dur: Duration = { base: base ?? 4, ...(dots ? { dots: Math.min(dots, 2) as 1 | 2 } : {}) }
  if (!validDuration(dur) || dots > 2) {
    report('approximated', 'unsupported written duration rounded to the notation grid')
    dur = durationFor(Math.round(durationTicks(dur) / 3) * 3) ?? { base: 64 }
  }
  const tm = child(node, 'time-modification')
  let ratio: Tuplet | undefined
  if (tm) {
    const n = number(tm, 'actual-notes'),
      m = number(tm, 'normal-notes')
    if (!(n > 0 && m > 0)) throw new Error('MusicXML: invalid time-modification ratio')
    ratio = { n, m, unit: typeBase(value(tm, 'normal-type')) ?? dur.base }
    if (children(tm, 'normal-dot').length)
      report('approximated', 'dotted tuplet normal-type flattened')
  }
  const sourceTicks = (number(node, 'duration') * 48) / divisions
  const written = durationTicks(dur) * (ratio ? ratio.m / ratio.n : 1)
  let ticks = grace ? 0 : written
  if (rest?.attrs.measure === 'yes') {
    ticks = sourceTicks || measureTicks
    dur = durationFor(ticks) ?? dur
  } else if (!base && !grace) {
    ticks = sourceTicks
    const writtenTicks = sourceTicks * (ratio ? ratio.n / ratio.m : 1)
    dur = durationFor(writtenTicks) ?? dur
    if (ratio && !value(tm, 'normal-type')) ratio.unit = dur.base
    if (!durationFor(writtenTicks))
      report('approximated', 'duration without a supported type quantized')
  } else if (!grace && value(node, 'duration') && !close(sourceTicks, written))
    report(
      'approximated',
      `duration ${sourceTicks} ticks disagrees with written value ${written}; written value used`,
    )
  const event: NoteEvent = { pitch: midi, dur }
  if (grace && midi !== null) {
    event.grace = grace.attrs.slash === 'yes' ? 'acciaccatura' : 'appoggiatura'
    if (Object.keys(grace.attrs).some((a) => a !== 'slash'))
      report('dropped', 'grace playback timing attributes')
  }
  const tie = [...children(node, 'tie'), ...descendants(node, 'tied')].some(
    (t) => t.attrs.type === 'start',
  )
  if (tie && !grace && midi !== null) event.tie = true
  const notations = child(node, 'notations')
  for (const dynamic of child(notations, 'dynamics')?.children ?? [])
    event.dyn = readDynamic(dynamic.name, report)
  const arts: NonNullable<NoteEvent['art']> = []
  for (const a of child(notations, 'articulations')?.children ?? []) {
    let art = a.name
    if (art === 'staccatissimo' || art === 'strong-accent' || art === 'marcato') {
      art = art === 'staccatissimo' ? 'staccato' : 'accent'
      report('approximated', `${a.name} as ${art}`)
    }
    if ((ARTICULATIONS as readonly string[]).includes(art)) arts.push(art as (typeof arts)[number])
    else report('dropped', a.name)
  }
  if (child(notations, 'fermata')) arts.push('fermata')
  if (arts.length) event.art = [...new Set(arts)]
  for (const n of notations?.children ?? []) {
    if (['articulations', 'fermata', 'tied', 'tuplet', 'dynamics'].includes(n.name)) continue
    if (n.name === 'ornaments' || n.name === 'technical') {
      for (const mark of n.children) report('dropped', mark.name)
    } else report('dropped', n.name)
  }
  if (child(node, 'lyric')) report('dropped', 'lyrics')
  for (const n of node.children)
    if (
      ![
        'pitch',
        'rest',
        'unpitched',
        'chord',
        'duration',
        'voice',
        'type',
        'dot',
        'staff',
        'tie',
        'notations',
        'lyric',
        'grace',
        'cue',
        'time-modification',
        'accidental',
        'stem',
        'beam',
        'notehead',
        'notehead-text',
        'instrument',
        'footnote',
        'level',
      ].includes(n.name)
    )
      report('dropped', `note ${n.name}`)
  const dynamics = node.attrs.dynamics
  if (dynamics !== undefined) {
    const vel = Number(dynamics) / 100
    event.vel = Math.max(0, Math.min(1, vel))
    if (!Number.isFinite(vel)) throw new Error('MusicXML: invalid note dynamics')
    if (vel !== event.vel) report('approximated', 'note velocity clamped to 0–1')
  }
  const tuplets = descendants(node, 'tuplet')
  return {
    event,
    start: 0,
    ticks,
    ...(ratio ? { ratio } : {}),
    stop: tuplets.some((t) => t.attrs.type === 'stop'),
    nested: tuplets.filter((t) => t.attrs.type === 'start').length > 1,
    tied: tie && midi !== null && !grace ? [midi] : [],
  }
}

/** Merge only simultaneous notes explicitly marked chord by the source. */
export function appendChord(previous: RawNote | undefined, note: RawNote, report: Report): boolean {
  if (
    !previous ||
    previous.event.pitch === null ||
    note.event.pitch === null ||
    !close(previous.ticks, note.ticks)
  ) {
    report('dropped', 'chord member with incompatible duration or missing pitched stem')
    return false
  }
  const pitches = [...(previous.event.chord ?? []), note.event.pitch].sort((a, b) => a - b)
  if (pitches.length > 15) {
    report('dropped', 'chord pitches beyond schema limit of 16')
    return false
  }
  previous.event.chord = pitches
  previous.tied.push(...note.tied)
  // a tie on every pitch is `true`, on some of them the list of those pitches
  if (previous.tied.length === pitches.length + 1) previous.event.tie = true
  else if (previous.tied.length) previous.event.tie = [...previous.tied].sort((a, b) => a - b)
  else delete previous.event.tie
  if (JSON.stringify(previous.event.art) !== JSON.stringify(note.event.art) && note.event.art)
    report('dropped', 'different articulations on chord members')
  return true
}

/** Split an exact duration into written tied fragments; rests have no ties. */
export function fragments(event: NoteEvent, ticks: number): NoteEvent[] {
  const durations = durationFor(ticks) ? [durationFor(ticks)!] : fillTicks(ticks)
  return durations.map((dur, i) => {
    const e: NoteEvent = { ...event, dur }
    if (i) {
      delete e.art
      delete e.dyn
      delete e.hairpin
      delete e.pedal
      delete e.tuplet
    }
    if (event.pitch !== null && i < durations.length - 1) e.tie = true
    return e
  })
}

export function normalizeVoice(
  raw: RawNote[],
  length: number,
  voice: number,
  report: Report,
): NoteEvent[] {
  const out: NoteEvent[] = []
  let cursor = 0
  const push = (event: NoteEvent) =>
    out.push({ ...event, ...(voice > 1 ? { voice: voice as 2 | 3 | 4 } : {}) })
  for (let i = 0; i < raw.length;) {
    const r = raw[i]!
    const start = Math.max(0, Math.min(length, Math.round(r.start / 3) * 3))
    if (start > cursor + 1e-6) {
      for (const e of fragments({ pitch: null, dur: { base: 4 } }, start - cursor)) push(e)
      report('approximated', 'voice gap filled with rests')
      cursor = start
    }
    if (r.event.grace) {
      push(r.event)
      i++
      continue
    }
    // A supported tuplet may have fractional internal offsets, but closes on the grid.
    if (r.ratio && !r.nested) {
      const t = r.ratio,
        writtenLength = (t.n * 192) / t.unit
      let sum = 0,
        end = i
      while (end < raw.length) {
        const candidate = raw[end]!
        if (candidate.event.grace) {
          end++
          continue
        }
        if (
          !candidate.ratio ||
          candidate.ratio.n !== t.n ||
          candidate.ratio.m !== t.m ||
          candidate.nested
        )
          break
        if (end > i && !close(candidate.start, raw[end - 1]!.start + raw[end - 1]!.ticks)) break
        sum += durationTicks(candidate.event.dur)
        end++
        if (sum >= writtenLength - 1e-6 || candidate.stop) break
      }
      const actualLength = (writtenLength * t.m) / t.n
      if (
        t.n >= 2 &&
        t.n <= 16 &&
        t.m >= 1 &&
        t.m <= 16 &&
        t.n !== t.m &&
        close(sum, writtenLength) &&
        close(r.start, cursor) &&
        cursor + actualLength <= length + 1e-6
      ) {
        for (let j = i; j < end; j++) push({ ...raw[j]!.event, ...(j === i ? { tuplet: t } : {}) })
        cursor += actualLength
        i = end
        continue
      }
    }
    if (r.ratio)
      report(
        'approximated',
        r.nested
          ? 'nested tuplets flattened to notation grid'
          : 'unsupported or incomplete tuplet flattened to notation grid',
      )
    if (r.start < cursor - 1e-6)
      report('approximated', 'overlapping events in one voice moved after the preceding event')
    const end = Math.max(cursor, Math.min(length, Math.round((r.start + r.ticks) / 3) * 3))
    if (!close(cursor, r.start) || !close(end - cursor, r.ticks))
      report('approximated', 'event timing rounded or clipped to notation grid')
    if (end > cursor) for (const e of fragments(r.event, end - cursor)) push(e)
    else report('dropped', 'event with no duration remaining in the bar')
    cursor = end
    i++
  }
  if (cursor < length) {
    for (const e of fragments({ pitch: null, dur: { base: 4 } }, length - cursor)) push(e)
    if (raw.length) report('approximated', 'underfull voice padded with rests')
  }
  // This also catches mistakes in normalization instead of emitting a corrupt native file.
  const timed = timeVoice(out)
  if (!close((timed.at(-1)?.start ?? 0) + (timed.at(-1)?.ticks ?? 0), length))
    throw new Error('MusicXML: measure cannot be represented on the notation grid')
  return out
}
