// SPDX-License-Identifier: Apache-2.0
/** Note decoding and mechanical voice/grid normalization. */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  ARTICULATIONS,
  ornamentNeeds,
  type Ornament,
  type OrnamentType,
  DURATION_BASES,
  LYRIC_VERSES,
  durationTicks,
  durationFor,
  eventPitches,
  fillTicks,
  validDuration,
  timeVoice,
  type Duration,
  type Lyric,
  type NoteEvent,
  type Tuplet,
  type VoiceNo,
} from '../model'
import { child, children, descendants, number, value, xmlText, type Xml } from './musicxml-xml'
import { MAX_KEPT_ON_NOTE, MAX_KEPT_XML, MAX_TUPLET } from '../file'
import { readDynamics } from './musicxml-directions'
import { UNKNOWN_LYRIC_LANG } from '../lyric-versions'
import { ornamentNeighbor, parseKey, spelledName } from '../theory'
import { MAX_STRINGS, setStrings } from '../tab'
import { moveName } from '../written-key'

export type Report = (kind: 'dropped' | 'approximated' | 'kept', what: string) => void
/**
 * An element the model does not hold, with the elements around it inside the note or
 * measure child it is in (outermost first), and what to report for it.
 */
export interface Lost {
  path: Xml[]
  what: string[]
}
type Lose = (path: Xml[], ...what: string[]) => void
/** The lost element in its containers, each with its attributes and only that branch. */
export const nest = (path: Xml[]): Xml =>
  path.length === 1 ? path[0]! : { ...path[0]!, children: [nest(path.slice(1))] }
/** Whether one more kept element fits (score-model.md, Kept MusicXML elements). */
export const fits = (xml: string, held: number, most: number) =>
  xml.length <= MAX_KEPT_XML && held < most
/** Keeps the note's lost elements on its event in source order, each reported kept or dropped. */
function keepLost(lost: Lost[], node: Xml, event: NoteEvent, report: Report): void {
  const order = node.children.flatMap((c) => (c.name === 'notations' ? c.children : [c]))
  const at = (l: Lost) => order.indexOf(l.path[0]!)
  for (const { path, what } of lost.sort((a, b) => at(a) - at(b))) {
    const xml = xmlText(nest(path))
    const kept = fits(xml, event.extra?.length ?? 0, MAX_KEPT_ON_NOTE)
    if (kept) (event.extra ??= []).push({ xml })
    for (const w of what) report(kept ? 'kept' : 'dropped', w)
  }
}
export const TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
export const typeBase = (name: string) => DURATION_BASES[TYPES.indexOf(name)]
export interface RawNote {
  event: NoteEvent
  start: number
  ticks: number
  ratio?: Tuplet
  stop?: boolean
  /** a tuplet starts at this note */
  begin?: boolean
  nested?: boolean
  /** the pitches whose tie starts here */
  tied: number[]
  /** a trill's wavy line stops on this note */
  wavyStop?: boolean
  /** the second note of a two-note tremolo */
  tremStop?: boolean
  /** the velocities of the chord members merged into this note, by pitch */
  memberVels?: Map<number, number>
  /** drawn without a notehead: maybe only a mark's placeholder (MusicXML › Mark placeholders) */
  placeholder?: boolean
  /** a rest the source does not print */
  hidden?: boolean
}
/** An ornament as read: its auxiliaries before an accidental written as words (import only). */
export type ReadOrnament = Ornament & { upperNatural?: number; lowerNatural?: number }
const ORNAMENT_NAMES: Record<string, OrnamentType> = {
  'trill-mark': 'trill',
  turn: 'turn',
  'delayed-turn': 'delayedTurn',
  'inverted-turn': 'invertedTurn',
  'delayed-inverted-turn': 'delayedInvertedTurn',
  mordent: 'mordent',
  'inverted-mordent': 'invertedMordent',
}
const ACCIDENTAL_ALTERS: Record<string, number> = {
  natural: 0,
  sharp: 1,
  flat: -1,
  'double-sharp': 2,
  'sharp-sharp': 2,
  'flat-flat': -2,
  'double-flat': -2,
}
const LETTERS = 'CDEFGAB'
/** The alteration a letter has at this point of the measure: earlier notes, else the key. */
type AuxAlter = (letter: string, octave: number) => number
export const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
/** The attribute a note's tablature string is in after `readTabs` (musicxml-tab.ts). */
export const TAB_STRING = 'gladoffice-string'
export const STEP_PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** What a cue note keeps as a rest: its time, voice, staff and tuplet. */
const CUE_REST = new Set(['duration', 'voice', 'type', 'dot', 'time-modification', 'staff'])

/**
 * MusicXML defines a cue note as silent: it becomes a rest of its length, and a cue grace
 * note or chord member is left out (interchange.md, MusicXML). Runs before the measure's
 * voices are assigned.
 */
export function silenceCues(measure: Xml, report: Report) {
  if (!measure.children.some((n) => n.name === 'note' && child(n, 'cue'))) return
  report('dropped', 'cue note (silent in MusicXML) left out')
  const leading = new Set<Xml>()
  const graces = new Map<string, Xml[]>()
  for (const node of measure.children) {
    // after a backup the next note is earlier, so the graces before it lead into nothing
    if (node.name === 'backup') graces.clear()
    if (node.name !== 'note') continue
    // the voice is the staff's own: a piano's two staves both use voice 1 (assignVoices)
    const voice = `${value(node, 'staff') || '1'}:${value(node, 'voice') || '1'}`
    if (child(node, 'grace')) graces.set(voice, [...(graces.get(voice) ?? []), node])
    else if (!child(node, 'chord')) {
      if (child(node, 'cue')) for (const g of graces.get(voice) ?? []) leading.add(g)
      graces.delete(voice)
    }
  }
  measure.children = measure.children.flatMap((node) => {
    if (leading.has(node)) return []
    if (node.name !== 'note' || !child(node, 'cue')) return [node]
    if (child(node, 'grace') || child(node, 'chord')) return []
    const tuplets = descendants(node, 'tuplet')
    const rest: Xml = { name: 'rest', attrs: {}, children: [], text: '' }
    return [
      {
        ...node,
        children: [
          rest,
          ...node.children.filter((c) => CUE_REST.has(c.name)),
          ...(tuplets.length
            ? [{ name: 'notations', attrs: {}, children: tuplets, text: '' }]
            : []),
        ],
      },
    ]
  })
}

export function readNote(
  node: Xml,
  divisions: number,
  transpose: number,
  /** fifths from the written key to the concert key */
  shift: number,
  report: Report,
  measureTicks: number,
  auxAlter: AuxAlter = () => 0,
  /** an unpitched note's General MIDI percussion key, its lane's (MusicXML › Percussion) */
  unpitchedKey?: number,
): RawNote {
  const grace = child(node, 'grace')
  const rest = child(node, 'rest')
  const pitch = child(node, 'pitch')
  let midi: number | null = null
  if (pitch) {
    const step = STEP_PITCH[value(pitch, 'step')]
    if (step === undefined) throw new Error('MusicXML: pitch requires a valid step')
    const raw = (number(pitch, 'octave') + 1) * 12 + step + number(pitch, 'alter') + transpose
    midi = Math.max(0, Math.min(127, Math.round(raw)))
    if (midi !== raw)
      report('approximated', 'microtonal or out-of-range pitch rounded to MIDI 0–127')
  } else if (!rest && child(node, 'unpitched') && unpitchedKey !== undefined) {
    midi = unpitchedKey
  } else if (!rest) {
    report(
      'dropped',
      child(node, 'unpitched')
        ? 'unpitched percussion replaced by rest'
        : 'note without pitch replaced by rest',
    )
  }
  /** what the model does not hold, kept on the event at the end (Kept MusicXML elements) */
  const lost: Lost[] = []
  const lose: Lose = (path, ...what) => lost.push({ path, what })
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
  // the names are of sounding pitches: a B♭ clarinet's written ones move with its key
  if (pitch) {
    const octaves = transpose % 12 === 0
    const name = spelledName({
      letter: LETTERS.indexOf(value(pitch, 'step')),
      alt: number(pitch, 'alter'),
      octave: number(pitch, 'octave') + (octaves ? transpose / 12 : 0),
    })
    const sounding = octaves ? name : moveName(name, shift, midi!)
    if (sounding) event.spelled = [sounding]
  }
  if (midi !== null && node.attrs[TAB_STRING])
    setStrings(event, [
      Math.min(MAX_STRINGS, Math.max(0, Math.round(Number(node.attrs[TAB_STRING]) || 0))),
    ])
  if (grace && midi !== null) {
    event.grace = grace.attrs.slash === 'yes' ? 'acciaccatura' : 'appoggiatura'
    if (Object.keys(grace.attrs).some((a) => a !== 'slash'))
      report('dropped', 'grace playback timing attributes')
  }
  const tie = [...children(node, 'tie'), ...descendants(node, 'tied')].some(
    (t) => t.attrs.type === 'start',
  )
  if (tie && !grace && midi !== null) event.tie = true
  // a note can have several: MuseScore writes a hidden tuplet's apart from its other marks
  const groups = children(node, 'notations')
  const notations = groups[0] && { ...groups[0], children: groups.flatMap((g) => g.children) }
  const marked = child(notations, 'dynamics')
  const notated = readDynamics(marked, report, (mark, ...what) => lose([marked!, mark], ...what))
  if (notated.dyn) event.dyn = notated.dyn
  if (notated.words.length) event.words = notated.words
  const slurs = children(notations, 'slur')
  const slurNumber = (t: Xml) => Math.max(1, Math.min(16, Number(t.attrs.number ?? 1) || 1))
  const ends = [...new Set(slurs.filter((t) => t.attrs.type === 'stop').map(slurNumber))]
  const starts = [...new Set(slurs.filter((t) => t.attrs.type === 'start').map(slurNumber))]
  if (ends.length || starts.length)
    event.slur = {
      ...(starts.length ? { start: starts } : {}),
      ...(ends.length ? { end: ends } : {}),
    }
  let wavyStop = false
  let tremStop = false
  for (const ornaments of children(notations, 'ornaments')) {
    let line = false
    const marks = children(ornaments, 'accidental-mark')
    for (const mark of ornaments.children) {
      const type = ORNAMENT_NAMES[mark.name]
      if (type) {
        if (event.orn) {
          lose([ornaments, mark], `second ornament ${mark.name}`)
          continue
        }
        if (midi === null || grace) {
          lose([ornaments, mark], mark.name)
          continue
        }
        const needs = ornamentNeeds(type)
        const step = value(pitch, 'step')
        const octave = number(pitch, 'octave')
        const at = LETTERS.indexOf(step)
        const neighbour = (direction: 1 | -1) => {
          const total = at + direction
          const letter = LETTERS[(total + 7) % 7]!
          const o = octave + Math.floor(total / 7)
          return { letter, natural: (o + 1) * 12 + STEP_PITCH[letter]! + transpose, octave: o }
        }
        const orn: ReadOrnament = { type }
        const written = (placement: 'above' | 'below') =>
          marks.find((m) =>
            needs.upper && needs.lower ? (m.attrs.placement ?? 'above') === placement : true,
          )
        for (const [direction, key] of [
          [1, 'upper'],
          [-1, 'lower'],
        ] as const) {
          if (!needs[key]) continue
          // an unpitched instrument has no note above or below: its trill is a roll (Percussion)
          if (!pitch) {
            orn[key] = orn[key === 'upper' ? 'upperNatural' : 'lowerNatural'] = midi
            continue
          }
          const n = neighbour(direction)
          const mark = written(direction === 1 ? 'above' : 'below')
          const alter = mark ? ACCIDENTAL_ALTERS[value(mark)] : undefined
          if (mark && alter === undefined) report('dropped', `accidental-mark ${value(mark)}`)
          orn[key] = n.natural + (alter ?? auxAlter(n.letter, n.octave))
          // the sign is on the letter beside the note's sounding name, as its pitch is kept
          const natural =
            transpose % 12
              ? ornamentNeighbor(midi, direction, parseKey('C major')!, 0, event.spelled)
              : n.natural
          orn[key === 'upper' ? 'upperNatural' : 'lowerNatural'] = natural
          // a hidden accidental-mark only fixes the pitch (our export writes one)
          const sign = orn[key]! - natural
          if (alter !== undefined && mark!.attrs['print-object'] !== 'no' && Math.abs(sign) <= 2)
            orn[key === 'upper' ? 'accUpper' : 'accLower'] = sign as -1
        }
        event.orn = orn
      } else if (mark.name === 'wavy-line') {
        if (mark.attrs.type === 'start') line = true
        if (mark.attrs.type === 'stop') wavyStop = true
      } else if (mark.name === 'tremolo') {
        const type = mark.attrs.type ?? 'single'
        const count = Number(value(mark) || 3)
        const marks = Math.max(1, Math.min(4, Math.round(count))) as 1 | 2 | 3 | 4
        if (count !== marks) report('approximated', `tremolo of ${count} marks as ${marks}`)
        if (midi === null || grace) lose([ornaments, mark], 'tremolo')
        else if (type === 'stop') tremStop = true
        else if (type === 'single' || type === 'unmeasured' || type === 'start')
          event.trem = {
            marks,
            ...(type === 'start' ? { pair: true as const } : {}),
            ...(type === 'unmeasured' ? { unmeasured: true as const } : {}),
          }
        else lose([ornaments, mark], `tremolo ${type}`)
      } else if (mark.name !== 'accidental-mark') lose([ornaments, mark], mark.name)
    }
    if (line) {
      if (event.orn?.type === 'trill') event.orn.line = true
      else report('dropped', 'wavy-line')
    }
  }
  const arts: NonNullable<NoteEvent['art']> = []
  // an export writes the kept articulations as a second element (Kept MusicXML elements)
  for (const articulations of children(notations, 'articulations'))
    for (const a of articulations.children) {
      // the strong accent (^) is marcato (docs/spec/music.md, Schema 4)
      const art = a.name === 'strong-accent' ? 'marcato' : a.name
      if ((ARTICULATIONS as readonly string[]).includes(art))
        arts.push(art as (typeof arts)[number])
      else lose([articulations, a], a.name)
    }
  if (child(notations, 'fermata')) arts.push('fermata')
  if (arts.length) event.art = [...new Set(arts)]
  for (const n of notations?.children ?? []) {
    if (
      ['articulations', 'fermata', 'tied', 'tuplet', 'dynamics', 'slur', 'ornaments'].includes(
        n.name,
      )
    )
      continue
    if (n.name === 'arpeggiate' && midi !== null && !grace) {
      event.arp = n.attrs.direction === 'down' ? 'down' : 'up'
      continue
    }
    lose([n], ...(n.name === 'technical' ? n.children.map((m) => m.name) : [n.name]))
  }
  // a two-note tremolo's 2:1 time modification is the tremolo's, not a tuplet
  if ((event.trem?.pair || tremStop) && ratio?.n === 2 && ratio.m === 1 && dur.base <= 32) {
    ratio = undefined
    dur = { ...dur, base: (dur.base * 2) as Duration['base'] }
    event.dur = dur
  } else if (event.trem?.pair || tremStop)
    report(
      'approximated',
      'two-note tremolo without a 2:1 time modification drawn at its sounding value',
    )
  const lyric = readLyrics(node, midi !== null && !grace, report, lose)
  if (lyric) event.lyric = lyric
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
      lose([n], `note ${n.name}`)
  keepLost(lost, node, event, report)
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
    begin: tuplets.some((t) => t.attrs.type === 'start'),
    nested: tuplets.filter((t) => t.attrs.type === 'start').length > 1,
    tied: tie && midi !== null && !grace ? [midi] : [],
    ...(wavyStop ? { wavyStop } : {}),
    ...(tremStop ? { tremStop } : {}),
    ...(midi !== null && !grace && value(node, 'notehead') === 'none' ? { placeholder: true } : {}),
    ...(rest && node.attrs['print-object'] === 'no' ? { hidden: true } : {}),
  }
}

const DELAYED: Partial<Record<OrnamentType, OrnamentType>> = {
  turn: 'delayedTurn',
  invertedTurn: 'delayedInvertedTurn',
}
/**
 * Silence the notehead-less notes of a measure's staff that only place a mark over a pitch
 * another voice already sounds, and give their ornament to that note (docs/spec/music.md,
 * MusicXML › Mark placeholders). A voice left with nothing but such notes, hidden rests and
 * gaps is removed.
 */
export function silencePlaceholders(voices: Map<number, RawNote[]>, report: Report): void {
  for (const [v, raw] of [...voices]) {
    let silenced = false
    for (const p of raw) {
      if (!p.placeholder) continue
      const pitch = p.event.pitch!
      const under = [...voices]
        .filter(([w]) => w !== v)
        .flatMap(([, notes]) => notes)
        .find(
          (o) =>
            !o.event.grace &&
            !o.placeholder &&
            (o.event.pitch === pitch || !!o.event.chord?.includes(pitch)) &&
            o.start <= p.start + 1e-6 &&
            p.start < o.start + o.ticks - 1e-6,
        )
      if (!under) continue
      const orn = p.event.orn
      if (orn && !under.event.orn) under.event.orn = { ...orn, type: DELAYED[orn.type] ?? orn.type }
      p.event = { pitch: null, dur: p.event.dur }
      p.tied = []
      p.placeholder = false
      p.hidden = true
      silenced = true
      report(
        'approximated',
        'placeholder note without a notehead silenced; its ornament moved to the sounding note',
      )
    }
    if (silenced && v !== 1 && raw.every((n) => n.hidden)) voices.delete(v)
  }
}

/**
 * A note's `<lyric>` elements as syllables (docs/spec/music.md, MusicXML › Lyrics): verse,
 * syllabic, text joined over elisions, and a starting extend.
 */
function readLyrics(node: Xml, pitched: boolean, report: Report, lose: Lose): Lyric[] | undefined {
  const lyrics = children(node, 'lyric')
  if (!lyrics.length) return undefined
  if (!pitched) {
    for (const l of lyrics) lose([l], 'lyric on a rest or grace note')
    return undefined
  }
  const out: Lyric[] = []
  lyrics.forEach((l, i) => {
    const n = Number(l.attrs.number)
    const verse = Number.isInteger(n) && n >= 1 ? n : i + 1
    if (verse > LYRIC_VERSES) return lose([l], `lyric verse above ${LYRIC_VERSES}`)
    // the language is the version for now; finishImportedLyrics makes the versions
    // (format-ops.md, Lyric versions)
    const version = l.attrs['xml:lang'] ?? child(l, 'text')?.attrs['xml:lang'] ?? UNKNOWN_LYRIC_LANG
    if (out.some((x) => x.version === version && (x.verse ?? 1) === verse))
      return lose([l], 'second lyric of a verse')
    let text = ''
    for (const c of l.children) {
      if (c.name === 'text') text += c.text
      else if (c.name === 'elision') text += c.text || ' '
    }
    text = text.trim()
    const extend = child(l, 'extend')
    if (!text) return lose([l], extend ? 'lyric extend stop' : 'lyric without text')
    if (text.length > 40) {
      text = cutText(text, 40)
      report('approximated', 'lyric text cut to 40 characters')
    }
    const syllabic = value(l, 'syllabic')
    out.push({
      text,
      version,
      ...(verse !== 1 ? { verse } : {}),
      ...(syllabic === 'begin' || syllabic === 'middle' || syllabic === 'end' ? { syllabic } : {}),
      ...(extend && (extend.attrs.type ?? 'start') === 'start' ? { extend: true as const } : {}),
    })
  })
  return out.length ? out : undefined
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
  const strings = new Map(
    [previous.event, note.event].flatMap((e) => eventPitches(e).map((p, i) => [p, e.strings?.[i]])),
  )
  previous.event.chord = pitches
  setStrings(
    previous.event,
    eventPitches(previous.event).map((p) => strings.get(p)),
  )
  previous.event.spelled?.push(...(note.event.spelled ?? []))
  // schema 4: a member's own velocity (its `dynamics`) is kept in chordVel
  const vels = (previous.memberVels ??= new Map<number, number>())
  vels.set(note.event.pitch, note.event.vel ?? 1)
  const first = previous.event.vel ?? 1
  const chordVel = pitches.map((p) => vels.get(p) ?? first)
  if (chordVel.some((v) => v !== first)) previous.event.chordVel = chordVel
  else delete previous.event.chordVel
  if (note.event.arp) previous.event.arp ??= note.event.arp
  // a chord member's lyrics go to the chord when it has none for that version and verse
  for (const l of note.event.lyric ?? [])
    if (
      !previous.event.lyric?.some(
        (p) => p.version === l.version && (p.verse ?? 1) === (l.verse ?? 1),
      )
    )
      previous.event.lyric = [...(previous.event.lyric ?? []), l]
  // a member's kept elements stay on its pitch (Kept MusicXML elements)
  for (const { xml } of note.event.extra ?? [])
    if (fits(xml, previous.event.extra?.length ?? 0, MAX_KEPT_ON_NOTE))
      (previous.event.extra ??= []).push({ xml, pitch: note.event.pitch })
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
      delete e.hairpinText
      delete e.pedal
      delete e.tuplet
      delete e.orn
      delete e.tech
      delete e.ottava
      delete e.words
      delete e.rehearsal
      delete e.lyric
      delete e.extra
      if (e.slur?.start) {
        // the slur starts on the first fragment and ends on the last
        e.slur = e.slur.end ? { end: e.slur.end } : undefined
        if (!e.slur) delete e.slur
      }
    }
    if (i < durations.length - 1 && e.slur?.end && durations.length > 1) {
      e.slur = e.slur.start ? { start: e.slur.start } : undefined
      if (!e.slur) delete e.slur
    }
    if (event.pitch !== null && i < durations.length - 1) e.tie = true
    return e
  })
}

/** A tuplet group of a voice, closed with rests where its notes sit on another staff. */
interface TupletGroup {
  start: number
  length: number
  events: NoteEvent[]
  /** the raw index after the group */
  end: number
  padded: boolean
  /** a rest of the group took the nearest written value */
  rounded: boolean
  /** rests passed over (stacked over the group's notes) */
  stacked: number
  unit: Tuplet['unit']
}
export const onGrid = (ticks: number) => close(ticks, Math.round(ticks / 3) * 3)
/** a rest with no mark (a fermata makes it one to keep) */
const plainRest = (n: RawNote) =>
  n.event.pitch === null && Object.keys(n.event).every((k) => k === 'pitch' || k === 'dur')
/**
 * Less than a tick, in performed ticks, that a source's rounded divisions put between a
 * tuplet's notes either way (a backup or forward of 2 at 480 divisions): the group keeps its
 * notes at their written places.
 */
export const SLIP = 0.5
/**
 * The tuplet group that starts at `raw[i]` (docs/spec/music.md, MusicXML): its notes of one
 * ratio, in order, inside one span of `m × unit` ticks. The span starts at a note marked
 * as the group's start, else ends at a note marked as its stop, else starts at the first
 * note and ends as soon as its notes fill a span. Places in the span without a note of this
 * voice (they were written on another staff) become rests of the group, so the group closes
 * and every note keeps its time.
 */
function tupletGroup(
  raw: RawNote[],
  i: number,
  cursor: number,
  length: number,
  /** the grace notes before `raw[i]`: they stay with it, after any rest that opens the group */
  lead: NoteEvent[],
): TupletGroup | undefined {
  const t = raw[i]!.ratio!
  const spanOf = (unit: number) => (192 * t.m) / unit
  let unit = t.unit
  let span = spanOf(unit)
  if (!(t.n >= 2 && t.n <= MAX_TUPLET && t.m >= 1 && t.m <= MAX_TUPLET && t.n !== t.m))
    return undefined
  const members: RawNote[] = []
  const stacked: RawNote[] = []
  let end = i
  let last: RawNote | undefined
  let groupStart = raw[i]!.begin ? raw[i]!.start : undefined
  const begun = groupStart
  const first = raw[i]!.start
  // A group begun at a marked start closes at a marked start or stop only where its notes
  // fill a whole span of one of their values: without <normal-type> each note's value is
  // its own (a quarter and an eighth under 3:2 make one span of eighths). A mark before
  // that is a slip of the source (Cádiz: a triplet marked start, stop, start).
  const fills = (to: number, slip: number) => {
    const whole = members.find((m) => m.ratio && Math.abs(to - first - spanOf(m.ratio.unit)) < slip)
    if (!whole) return false
    unit = whole.ratio!.unit
    span = spanOf(unit)
    return true
  }
  const closes = (to: number) => begun === undefined || fills(to, 1e-6)
  while (end < raw.length) {
    const c = raw[end]!
    if (c.event.grace) {
      members.push(c)
      end++
      continue
    }
    // a rest the source stacks over the group's notes in their own voice (Liszt's 17:7 run in
    // the Hungarian Rhapsody No. 2, bar 25) sounds nothing: the group passes over it, unless the
    // rest carries a mark (a fermata)
    if (last && !c.ratio && plainRest(c) && c.start < last.start + last.ticks - SLIP) {
      stacked.push(c)
      end++
      continue
    }
    if (!c.ratio || c.ratio.n !== t.n || c.ratio.m !== t.m || c.nested) break
    if (last && c.start < last.start + last.ticks - SLIP) break
    if (last && c.begin && closes(last.start + last.ticks)) break
    if (groupStart !== undefined && c.start + c.ticks > groupStart + span + SLIP) break
    members.push(c)
    last = c
    end++
    if (c.stop && closes(c.start + c.ticks)) break
    // without marks the next group may follow at once (two triplets in a row)
    if (
      begun === undefined &&
      onGrid(first) &&
      fills(c.start + c.ticks, Math.min(SLIP, c.ticks / 2))
    )
      break
  }
  if (!last) return undefined
  // graces after the group's last note belong to the next group, and rests after it are not
  // stacked over it
  while (raw[end - 1] !== last) {
    if (raw[end - 1]!.event.grace) members.pop()
    else stacked.pop()
    end--
  }
  const lastEnd = last.start + last.ticks
  // a first note off the grid without marks (the marks are on the other staff of a cross-staff
  // group) starts in the span before it
  groupStart ??=
    last.stop && !raw[i]!.begin
      ? lastEnd - span
      : onGrid(first)
        ? first
        : Math.floor(first / span) * span
  // a note of the voice inside the span that is not the group's (a nested tuplet) would be
  // covered by the group's closing rest
  const next = raw.slice(end).find((n) => !n.event.grace)
  if (next && next.start < groupStart + span - SLIP) return undefined
  if (
    groupStart < cursor - 1e-6 ||
    !onGrid(groupStart) ||
    lastEnd > groupStart + span + SLIP ||
    groupStart + span > length + 1e-6 ||
    stacked.some((s) => s.start + s.ticks > groupStart! + span + SLIP)
  )
    return undefined
  groupStart = Math.round(groupStart / 3) * 3
  const scale = t.n / t.m
  const events: NoteEvent[] = []
  let at = groupStart
  let padded = false
  let rounded = false
  let graces = [...lead]
  // `at` is where the group's written values have reached, so a slip never moves a note
  const rest = (to: number) => {
    // a gap of a written value is a rest even when it lasts less than a slip (a 64th of 40:4)
    const exact = to - at > 1e-6 && onGrid((to - at) * scale)
    if (!exact && to - at < SLIP) return true
    // a gap of no written value (a forward of 71 of 480 in the rhapsody's 63:16 run) takes the
    // nearest one where that moves the notes after it by less than a slip
    const written = Math.round(((to - at) * scale) / 3) * 3
    if (Math.abs(written / scale - (to - at)) >= SLIP) return false
    if (!exact) rounded = true
    for (const dur of fillTicks(written)) events.push({ pitch: null, dur })
    padded = true
    at += written / scale
    return true
  }
  for (const m of members) {
    if (m.event.grace) {
      graces.push(m.event)
      continue
    }
    if (m.start <= at - SLIP || !rest(m.start)) return undefined
    events.push(...graces, m.event)
    graces = []
    at += m.ticks
  }
  if (!rest(groupStart + span)) return undefined
  // a slip may hide a member with no written value (a 1024th of 2/480 read as a quarter)
  const written = events.reduce((sum, e) => sum + (e.grace ? 0 : durationTicks(e.dur)), 0)
  if (!close(written, span * scale)) return undefined
  return {
    start: groupStart,
    length: span,
    events,
    end,
    padded,
    rounded,
    stacked: stacked.length,
    unit,
  }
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
    out.push({ ...event, ...(voice > 1 ? { voice: voice as Exclude<VoiceNo, 1> } : {}) })
  for (let i = 0; i < raw.length;) {
    const r = raw[i]!
    let head = i
    while (raw[head]?.event.grace) head++
    const h = raw[head]
    // A supported tuplet may have fractional internal offsets, but closes on the grid.
    if (h?.ratio && !h.nested) {
      const lead = raw.slice(i, head).map((n) => n.event)
      const group = tupletGroup(raw, head, cursor, length, lead)
      if (group) {
        if (group.start > cursor + 1e-6) {
          for (const e of fragments({ pitch: null, dur: { base: 4 } }, group.start - cursor))
            push(e)
          report('approximated', 'voice gap filled with rests')
        }
        let first = true
        for (const e of group.events) {
          push(first && !e.grace ? { ...e, tuplet: { ...h.ratio, unit: group.unit } } : e)
          if (!e.grace) first = false
        }
        if (group.padded) report('approximated', 'voice gap filled with rests')
        if (group.rounded)
          report('approximated', 'event timing rounded or clipped to notation grid')
        if (group.stacked)
          report('approximated', "rest over a tuplet's notes in one voice left out")
        cursor = group.start + group.length
        i = group.end
        continue
      }
    }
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
    // a rest the source stacks back over the voice's notes (Holst, Jupiter, bar 316) sounds
    // nothing: moved after the note before it, it would leave the notes after it no time
    if (
      !r.ratio &&
      plainRest(r) &&
      r.start < cursor - 1e-6 &&
      // a sounding note (a cue is a rest by now) in what is left of the rest after the cursor
      raw
        .slice(i + 1)
        .some(
          (n) =>
            n.event.pitch !== null &&
            !n.event.grace &&
            n.start < r.start + r.ticks - 1e-6 &&
            n.start + n.ticks > cursor + 1e-6,
        )
    ) {
      report('approximated', 'rest over notes in one voice left out')
      i++
      continue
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
