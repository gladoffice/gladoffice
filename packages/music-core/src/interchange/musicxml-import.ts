// SPDX-License-Identifier: Apache-2.0
/** Score assembly: source-order parts, staff-local voices and shared bar context. */
import {
  PRESETS,
  barTicks,
  defaultMaster,
  defaultMix,
  defaultParams,
  sectionContexts,
  timeVoice,
  voiceEvents,
  voicesIn,
  type Bar,
  type InstrumentPreset,
  type MusicDoc,
  isAccentDynamic,
  type Dynamic,
  type Pedal,
  type TimeSig,
  type Track,
  type TrackClef,
  type VoiceNo,
} from '../model'
import { parseMusicFile, serialize } from '../file'
import { applyImportMix } from './import-mix'
import { trackClef } from '../tracks'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { percussionPreset, presetForProgram } from './gm'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'
import {
  appendChord,
  close,
  normalizeVoice,
  readNote,
  silencePlaceholders,
  type RawNote,
  type ReadOrnament,
  type Report,
} from './musicxml-notes'
import {
  mergeMark,
  readDirection,
  readHarmony,
  readKey,
  readSound,
  readTime,
  type DirectionMark,
  type DirectionResult,
} from './musicxml-directions'

/** our presets longest first, so a name finds the most specific one */
const PRESET_NAMES = Object.keys(PRESETS).sort((a, b) => b.length - a.length)

/**
 * A part's preset: our own preset name (as our export writes it), else its General MIDI
 * program (MusicXML counts programs and channels from 1), else a preset its instrument or
 * part name names as a word ("Piano", "Violin I"), else General MIDI's default program,
 * the acoustic piano.
 */
function presetForPart(definition: Xml | undefined): InstrumentPreset {
  const name = value(child(definition, 'score-instrument'), 'instrument-name')
  if (Object.hasOwn(PRESETS, name)) return name as InstrumentPreset
  const midi = child(definition, 'midi-instrument')
  const program = number(midi, 'midi-program', 0)
  if (program >= 1 && program <= 128)
    return presetForProgram(program - 1, number(midi, 'midi-channel', 1) - 1)
  const words = `${name} ${value(definition, 'part-name')}`.toLowerCase()
  const named = PRESET_NAMES.find((preset) =>
    new RegExp(`\\b${preset.toLowerCase()}\\b`).test(words),
  )
  return (named as InstrumentPreset | undefined) ?? presetForProgram(0, 0)
}
/** The key an unpitched instrument without a General MIDI key plays (a woodblock). */
const WOODBLOCK_KEY = 76
/** An unpitched instrument of a part: its name and General MIDI percussion key (0-based). */
interface Percussion {
  name: string
  key?: number
}
interface SourcePart {
  name: string
  preset: InstrumentPreset
  measures: Xml[]
  staves: string[]
  /**
   * Lanes by staff: the staff itself for pitched notes, `staff|instrument` for each
   * unpitched instrument written on it (docs/spec/music.md, MusicXML › Percussion).
   */
  lanes: Map<string, string[]>
  percussion: Map<string, Percussion>
  tracks: Map<string, Track>
  /** the source voice → our voice of each lane in the measures so far */
  voices: Map<string, Map<string, number>>
  /** the lane each source voice (`staff:voice`) last wrote to */
  lastLane: Map<string, string>
  /** each staff's first clef, when it is one a track can have (Tracks › Clef) */
  clefs: Map<string, TrackClef>
}

/** A MusicXML clef's sign and line as a track's clef: G2, F4, C3, C4; others none. */
const CLEFS: Record<string, TrackClef> = { G2: 'treble', F4: 'bass', C3: 'alto', C4: 'tenor' }

/** Each staff's first clef in the part (later clef changes are not read). */
function firstClefs(measures: Xml[]): Map<string, TrackClef> {
  const seen = new Set<string>()
  const clefs = new Map<string, TrackClef>()
  for (const m of measures)
    for (const clef of descendants(m, 'clef')) {
      const staff = clef.attrs.number || '1'
      if (seen.has(staff)) continue
      seen.add(staff)
      const read = CLEFS[`${value(clef, 'sign')}${value(clef, 'line')}`]
      if (read && !child(clef, 'clef-octave-change')) clefs.set(staff, read)
    }
  return clefs
}
interface MeasureData {
  notes: Map<string, Map<number, RawNote[]>>
  directions: DirectionMark[]
  report: Report
  /** the source voice → our voice of each lane in this measure */
  voices: Map<string, Map<string, number>>
}
/** The unpitched instruments of a part definition, by id. */
function percussionOf(definition: Xml): Map<string, Percussion> {
  const out = new Map<string, Percussion>()
  const names = new Map(
    children(definition, 'score-instrument').map((s) => [
      s.attrs.id ?? '',
      value(s, 'instrument-name').replace(/\s+/g, ' ').trim(),
    ]),
  )
  for (const midi of children(definition, 'midi-instrument')) {
    const id = midi.attrs.id ?? ''
    const unpitched = number(midi, 'midi-unpitched', 0)
    out.set(id, {
      name: names.get(id) || id,
      ...(unpitched >= 1 && unpitched <= 128 ? { key: unpitched - 1 } : {}),
    })
  }
  for (const [id, name] of names) if (!out.has(id)) out.set(id, { name: name || id })
  return out
}
/**
 * A lane's instrument: the one its notes name, else the part's only (or first) unpitched
 * instrument with a General MIDI key.
 */
function laneInstrument(part: SourcePart, lane: string): Percussion {
  const id = lane.slice(lane.indexOf('|') + 1)
  const named = part.percussion.get(id)
  if (named?.key !== undefined) return named
  const keyed = [...part.percussion.values()].find((p) => p.key !== undefined)
  return keyed ?? named ?? { name: '' }
}
/**
 * Each note's lane, and our voice for each source voice of each lane in this measure
 * (docs/spec/music.md, MusicXML): a source voice keeps its number from earlier measures
 * when it is free, else takes the lowest free one, so voices are counted per measure.
 */
function assignVoices(part: SourcePart, measure: Xml, data: MeasureData): Map<Xml, string> {
  const laneOfNote = new Map<Xml, string>()
  const voiceLane = new Map<string, string>()
  const order = new Map<string, string[]>()
  for (const node of measure.children) {
    if (node.name !== 'note') continue
    const staff = value(node, 'staff') || '1',
      voice = value(node, 'voice') || '1'
    const key = `${staff}:${voice}`
    const first = part.lanes.get(staff)?.[0] ?? staff
    // a rest belongs to the lane its voice writes to
    let lane =
      child(node, 'pitch') || child(node, 'unpitched')
        ? laneOf(node, staff)
        : (voiceLane.get(key) ?? part.lastLane.get(key) ?? first)
    if (!part.tracks.has(lane) || (!lane.startsWith(`${staff}|`) && lane !== staff)) lane = first
    voiceLane.set(key, lane)
    laneOfNote.set(node, lane)
    const list = order.get(lane) ?? []
    if (!list.includes(voice)) list.push(voice)
    order.set(lane, list)
  }
  for (const [key, lane] of voiceLane) part.lastLane.set(key, lane)
  for (const [lane, sources] of order) {
    const before = part.voices.get(lane) ?? new Map<string, number>()
    const map = new Map<string, number>()
    const taken = new Set<number>()
    // numbers above 4 only when the measure has more than four voices
    const highest = Math.max(4, sources.length)
    for (const v of sources) {
      const n = before.get(v)
      if (n !== undefined && n <= highest && !taken.has(n)) {
        map.set(v, n)
        taken.add(n)
      }
    }
    for (const v of sources)
      if (!map.has(v)) {
        let n = 1
        while (taken.has(n)) n++
        map.set(v, n)
        taken.add(n)
      }
    data.voices.set(lane, map)
    const next = new Map([...before].filter(([v, n]) => !map.has(v) && !taken.has(n)))
    for (const [v, n] of map) next.set(v, n)
    part.voices.set(lane, next)
  }
  return laneOfNote
}
/** The lane of a note: its staff, or `staff|instrument` for an unpitched note. */
function laneOf(node: Xml, staff: string): string {
  if (!child(node, 'unpitched')) return staff
  return `${staff}|${child(node, 'instrument')?.attrs.id ?? ''}`
}
interface Change {
  index: number
  field: 'key' | 'timeSig' | 'tempo'
  value: string | TimeSig | number
  report: Report
}

export function importScore(root: Xml, options: ImportOptions): ImportResult {
  if (!['score-partwise', 'score-timewise'].includes(root.name))
    throw new Error('MusicXML: expected score-partwise or score-timewise')
  const report: InterchangeNote[] = [],
    reported = new Set<string>()
  const reporter =
    (part: string, measure?: Xml, index = 0): Report =>
    (kind, what) => {
      const label = measure?.attrs.number ?? String(index + 1)
      const numeric = /^-?\d+(?:\.\d+)?$/.test(label) ? Number(label) : index + 1
      const key = JSON.stringify([part, label, kind, what])
      if (reported.has(key)) return
      reported.add(key)
      report.push({
        kind,
        part,
        ...(measure ? { measure: numeric } : {}),
        what: /^-?\d+(?:\.\d+)?$/.test(label) ? what : `[measure ${label}] ${what}`,
      })
    }
  const definitions = children(child(root, 'part-list'), 'score-part')
  const ids = definitions.map((p) => p.attrs.id)
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    throw new Error('MusicXML: part IDs must be present and unique')
  if (!definitions.length) throw new Error('MusicXML: part-list has no score parts')
  const sourcePartIds =
    root.name === 'score-partwise'
      ? children(root, 'part')
      : children(root, 'measure').flatMap((m) => children(m, 'part'))
  if (sourcePartIds.some((p) => !ids.includes(p.attrs.id)))
    throw new Error('MusicXML: part is missing from part-list')
  const parts: SourcePart[] = definitions.map((definition) => {
    const id = definition.attrs.id!
    const measures =
      root.name === 'score-partwise'
        ? children(
            children(root, 'part').find((p) => p.attrs.id === id),
            'measure',
          )
        : children(root, 'measure').map((m) => ({
            ...m,
            children: children(m, 'part').find((p) => p.attrs.id === id)?.children ?? [],
          }))
    const staves = new Set<string>(['1'])
    /** lanes by staff in order of appearance; a staff's pitched lane comes first */
    const used = new Map<string, Set<string>>()
    for (const m of measures) {
      for (const staff of descendants(m, 'staff')) staves.add(value(staff))
      for (const count of descendants(m, 'staves'))
        for (let s = 1; s <= Number(value(count)); s++) staves.add(String(s))
      for (const n of descendants(m, 'note')) {
        if (!child(n, 'pitch') && !child(n, 'unpitched')) continue
        const staff = value(n, 'staff') || '1'
        const lanes = used.get(staff) ?? new Set<string>()
        used.set(staff, lanes)
        lanes.add(laneOf(n, staff))
      }
    }
    const staffList = [...staves].filter(Boolean).sort((a, b) => Number(a) - Number(b))
    const lanes = new Map(
      staffList.map((staff) => {
        const list = [...(used.get(staff) ?? [])]
        const unpitched = list.filter((l) => l !== staff)
        // a staff with only unpitched notes needs no pitched lane
        return [
          staff,
          unpitched.length && !list.includes(staff) ? unpitched : [staff, ...unpitched],
        ]
      }),
    )
    return {
      name: value(definition, 'part-name').replace(/\s+/g, ' ').trim() || id,
      preset: presetForPart(definition),
      measures,
      staves: staffList,
      lanes,
      percussion: percussionOf(definition),
      tracks: new Map(),
      voices: new Map(),
      lastLane: new Map(),
      clefs: firstClefs(measures),
    }
  })
  const title =
    value(child(root, 'work'), 'work-title') ||
    value(root, 'movement-title') ||
    options.title ||
    'Score'
  const composer = children(child(root, 'identification'), 'creator')
    .filter((c) => c.attrs.type === 'composer')
    .map((c) => value(c))
    .join('; ')
  const bars: Bar[] = Array.from(
    { length: Math.max(...parts.map((p) => p.measures.length)) },
    () => ({ notes: {} }),
  )
  if (!bars.length) throw new Error('MusicXML: score has no measures')
  const doc: MusicDoc = {
    format: 'gladmusic',
    schema: 2,
    meta: { title, ...(composer ? { composer } : {}) },
    global: { bpm: 100, key: 'C major', timeSig: [4, 4] },
    seed: 1,
    sections: [{ id: 'score', name: title.slice(0, 80), bars }],
    form: ['score'],
    tracks: [],
    master: defaultMaster(),
  }
  /** unpitched lanes played by the woodblock fallback, reported at their first note */
  const woodblockLanes = new Map<string, string>()
  for (const part of parts)
    for (const staff of part.staves) {
      const lanes = part.lanes.get(staff)!
      const staffName = part.staves.length > 1 ? `${part.name} ${staff}` : part.name
      for (const lane of lanes) {
        let preset = part.preset
        let name = staffName
        if (lane !== staff) {
          const instrument = laneInstrument(part, lane)
          const found = percussionPreset(instrument.key)
          preset = found ?? 'woodblock'
          if (!found) woodblockLanes.set(`${part.name}\u0000${lane}`, instrument.name)
          if (lanes.length > 1 && instrument.name) name = `${staffName} ${instrument.name}`
        }
        const track: Track = {
          id: `track${doc.tracks.length + 1}`,
          name: name.slice(0, 80),
          kind: 'notes',
          instrument: { preset, params: defaultParams(preset) },
          mix: defaultMix(),
        }
        part.tracks.set(lane, track)
        doc.tracks.push(track)
      }
    }
  const changes: Change[] = []
  const rawParts: MeasureData[][] = []
  const partials = new Map<number, { ticks: number; report: Report }>()
  // measures that end early in every part (null: a part fills it) (MusicXML, Implicit)
  const early = new Map<number, { ticks: number; report: Report } | null>()
  /** measures whose notes run past the time signature: the longest part's length */
  const overfull = new Map<number, { ticks: number; report: Report; declared: boolean }>()
  const ramps: {
    index: number
    type: string
    at: number
    report: Report
    words: string
    staff: string
    directions: DirectionMark[]
  }[] = []
  /** mid-bar tempo changes by bar */
  const tempoAt = new Map<number, { at: number; bpm: number; report: Report }[]>()
  const setField = (bar: Bar, field: keyof Bar, v: unknown, r: Report) => {
    if (bar[field] !== undefined && JSON.stringify(bar[field]) !== JSON.stringify(v)) {
      r('approximated', `conflicting ${field}; first part's value used`)
      return
    }
    Object.assign(bar, { [field]: v })
  }
  for (const part of parts) {
    const measures: MeasureData[] = []
    let divisions = 1,
      meter: TimeSig = [4, 4],
      transpose = 0,
      fifths = 0
    /** staves whose text crescendo has dashes still running */
    const openDashes = new Set<string>()
    /** a trill whose wavy line is open, by staff: where its note ends */
    const openWavy = new Map<string, { measure: number; end: number; tied: boolean }>()
    let activeEnding: number[] | undefined
    for (let mi = 0; mi < bars.length; mi++) {
      const measure = part.measures[mi],
        bar = bars[mi]!
      const r = reporter(part.name, measure, mi)
      const data: MeasureData = { notes: new Map(), directions: [], report: r, voices: new Map() }
      measures.push(data)
      if (!measure) {
        r('approximated', 'missing measure filled with rests')
        continue
      }
      const laneOfNote = assignVoices(part, measure, data)
      if (activeEnding) setField(bar, 'ending', [...activeEnding], r)
      /** where the source's own `<duration>`s put the cursor: it decides a measure's length */
      let source = 0,
        sourceStart = 0
      let cursor = 0,
        maxTime = 0,
        noteEnd = 0
      /** the alteration of each letter and octave so far in the measure, by staff */
      const accidentals = new Map<string, number>()
      const keyAlter = (letter: string) => {
        const order = fifths >= 0 ? 'FCGDAEB' : 'BEADGCF'
        const count = Math.min(7, Math.abs(fifths))
        return order.slice(0, count).includes(letter) ? Math.sign(fifths) : 0
      }
      let nextMeter: TimeSig | undefined
      const last = new Map<string, RawNote>()
      const previousNode = new Map<string, Xml>()
      const openTuplets = new Map<string, Set<string>>()
      const addChange = (field: Change['field'], v: Change['value'], at = cursor) => {
        if (field === 'tempo' && at > 1e-6 && at < barTicks(meter) - 1e-6) {
          // a mid-bar tempo stays at its tick (docs/spec/music.md, Schema 3)
          const tick = Math.round(at)
          if (!close(tick, at)) r('approximated', 'mid-bar tempo rounded to a whole tick')
          const list = tempoAt.get(mi) ?? []
          tempoAt.set(mi, list)
          const same = list.find((t) => t.at === tick)
          if (same && same.bpm !== v)
            r('approximated', "conflicting tempo; first part's value used")
          else if (!same) list.push({ at: tick, bpm: v as number, report: r })
          return
        }
        const index = mi + (at > 1e-6 ? 1 : 0)
        if (index !== mi) r('approximated', `mid-bar ${field} moved to next bar start`)
        if (index >= bars.length) {
          r('dropped', `${field} change after final bar`)
          return
        }
        changes.push({ index, field, value: v, report: r })
      }
      const direction = (result: DirectionResult, at: number) => {
        const staff = result.staff ?? '1'
        if (result.dashesStop && openDashes.delete(staff))
          result.marks.push({
            at,
            staff,
            voice: '',
            skipGrace: 0,
            marks: { hairpin: 'end' },
            report: r,
          })
        for (const mark of result.marks)
          if (mark.marks.hairpinText?.dashes) openDashes.add(mark.staff)
          else if (mark.marks.hairpin === 'cresc' || mark.marks.hairpin === 'dim')
            openDashes.delete(mark.staff)
        for (const mark of result.marks) {
          const lane = part.lanes.get(mark.staff)?.[0] ?? mark.staff
          const v = mark.voice ? (data.voices.get(lane)?.get(mark.voice) ?? 1) : 1
          mark.skipGrace = (data.notes.get(lane)?.get(v) ?? []).filter(
            (n) => n.event.grace && close(n.start, at),
          ).length
        }
        data.directions.push(...result.marks)
        if (result.tempo !== undefined) addChange('tempo', result.tempo, at)
        if (result.ramp)
          ramps.push({
            index: mi,
            at,
            type: result.ramp,
            report: r,
            words: result.rampWords ?? result.ramp,
            staff,
            directions: data.directions,
          })
        for (const [key, v] of Object.entries(result.fields)) setField(bar, key as keyof Bar, v, r)
      }
      for (const node of measure.children) {
        if (node.name === 'attributes') {
          if (child(node, 'divisions')) {
            divisions = number(node, 'divisions')
            if (!(divisions > 0)) throw new Error('MusicXML: divisions must be positive')
          }
          for (const key of children(node, 'key')) {
            addChange('key', readKey(key, r))
            fifths = Math.max(-7, Math.min(7, Math.round(number(key, 'fifths'))))
          }
          for (const time of children(node, 'time')) {
            const newMeter = readTime(time, r)
            if (cursor > 1e-6) nextMeter = newMeter
            else meter = newMeter
            addChange('timeSig', newMeter)
          }
          const trans = child(node, 'transpose')
          if (trans) {
            transpose = number(trans, 'chromatic') + 12 * number(trans, 'octave-change')
            r('approximated', 'transposing instrument converted to sounding MIDI pitches')
          }
          for (const style of children(node, 'measure-style'))
            for (const mark of style.children)
              if (mark.name !== 'multiple-rest') r('dropped', `measure-style ${mark.name}`)
          const multiple = descendants(node, 'multiple-rest')[0]
          if (multiple && Number(value(multiple)) > part.measures.length - mi)
            r('dropped', 'multiple-measure rest missing underlying measures')
          for (const a of node.children)
            if (
              ![
                'divisions',
                'key',
                'time',
                'staves',
                'clef',
                'transpose',
                'staff-details',
                'measure-style',
                'instruments',
              ].includes(a.name)
            )
              r('dropped', `attributes ${a.name}`)
        } else if (node.name === 'backup' || node.name === 'forward') {
          const move =
            ((node.name === 'backup' ? -1 : 1) * number(node, 'duration') * 48) / divisions
          cursor += move
          source = Math.max(0, source + move)
          if (cursor < -1e-6) {
            r('approximated', 'backup before measure start clamped')
            cursor = 0
          }
          maxTime = Math.max(maxTime, cursor)
        } else if (node.name === 'note') {
          const staff = value(node, 'staff') || '1',
            voice = value(node, 'voice') || '1'
          const lane = laneOfNote.get(node)!
          const voiceNo = data.voices.get(lane)!.get(voice)!
          const fallback = `${part.name}\u0000${lane}`
          if (woodblockLanes.has(fallback)) {
            r(
              'approximated',
              `unpitched ${woodblockLanes.get(fallback) || 'percussion'} without a General MIDI percussion preset played by woodblock`,
            )
            woodblockLanes.delete(fallback)
          }
          const raw = readNote(
            node,
            divisions,
            transpose,
            r,
            barTicks(meter),
            (letter, octave) => accidentals.get(`${staff}:${letter}${octave}`) ?? keyAlter(letter),
            lane === staff ? undefined : (laneInstrument(part, lane).key ?? WOODBLOCK_KEY),
          )
          const written = child(node, 'pitch')
          if (written)
            accidentals.set(
              `${staff}:${value(written, 'step')}${number(written, 'octave')}`,
              number(written, 'alter'),
            )
          if (raw.event.orn?.line)
            openWavy.set(staff, {
              measure: mi,
              end: cursor + raw.ticks,
              tied: !!raw.event.tie,
            })
          if (raw.wavyStop) {
            const open = openWavy.get(staff)
            openWavy.delete(staff)
            const start = child(node, 'chord')
              ? (last.get(`${staff}:${voice}`)?.start ?? cursor)
              : cursor
            if (
              open &&
              !open.tied &&
              (mi > open.measure || (mi === open.measure && start > open.end + 1e-6))
            )
              r('approximated', "trill wavy line past its note's end drawn over the note")
          }
          const key = `${staff}:${voice}`
          if (!child(node, 'chord')) {
            const open = openTuplets.get(key) ?? new Set<string>()
            for (const mark of descendants(node, 'tuplet')) {
              const id = mark.attrs.number ?? '1'
              if (mark.attrs.type === 'start') {
                if (open.size && !open.has(id)) raw.nested = true
                open.add(id)
              }
              if (open.size > 1) raw.nested = true
              if (mark.attrs.type === 'stop') open.delete(id)
            }
            openTuplets.set(key, open)
          }
          const chord = !!child(node, 'chord')
          raw.start = chord ? (last.get(key)?.start ?? cursor) : cursor
          if (voiceNo > 8) {
            r('dropped', `voice ${voice} beyond eight voices per staff`)
            if (!chord) cursor += raw.ticks
            maxTime = Math.max(maxTime, cursor)
            continue
          }
          if (!data.notes.has(lane)) data.notes.set(lane, new Map())
          const voices = data.notes.get(lane)!
          if (!voices.has(voiceNo)) voices.set(voiceNo, [])
          const previous = last.get(key)
          // a chord member of another lane (another percussion instrument) is its own note there
          if (chord && previous && laneOfNote.get(previousNode.get(key)!) === lane)
            appendChord(previous, raw, r)
          else if (chord && previous) voices.get(voiceNo)!.push(raw)
          else if (chord) appendChord(undefined, raw, r)
          else {
            voices.get(voiceNo)!.push(raw)
            last.set(key, raw)
            previousNode.set(key, node)
          }
          if (!chord) cursor += raw.ticks
          maxTime = Math.max(maxTime, cursor)
          if (!raw.event.grace) {
            const ticks = child(node, 'duration')
              ? (number(node, 'duration') * 48) / divisions
              : raw.ticks
            if (!chord) {
              sourceStart = source
              source += ticks
            }
            noteEnd = Math.max(noteEnd, sourceStart + ticks)
          }
        } else if (node.name === 'direction') {
          const at = cursor + (number(node, 'offset') * 48) / divisions
          direction(readDirection(node, at, r), at)
        } else if (node.name === 'sound') {
          const result: DirectionResult = { marks: [], fields: {} }
          readSound(node, result, r)
          if (result.pedal)
            result.marks.push({
              at: cursor,
              staff: '1',
              voice: '',
              skipGrace: 0,
              marks: { pedal: result.pedal },
              report: r,
            })
          direction(result, cursor)
        } else if (node.name === 'harmony') {
          const at = cursor + (number(node, 'offset') * 48) / divisions
          const rawBeat = 1 + at / (192 / meter[1])
          const beat = Math.max(1, Math.min(meter[0], Math.round(rawBeat)))
          if (!close(rawBeat, beat))
            r('approximated', 'off-beat harmony rounded to nearest whole beat')
          const symbol = readHarmony(node, r)
          if (symbol) {
            bar.chords ??= []
            const old = bar.chords.find((c) => c.beat === beat)
            if (old && old.symbol !== symbol)
              r('approximated', 'conflicting harmony; first part used')
            else if (!old) bar.chords.push({ beat, symbol })
          }
        } else if (node.name === 'barline') {
          const repeat = child(node, 'repeat')
          if (repeat?.attrs.direction === 'forward') {
            const target = node.attrs.location === 'left' ? bar : bars[mi + 1]
            if (target) setField(target, 'repeatStart', true, r)
            else r('dropped', 'forward repeat after final bar')
          }
          if (repeat?.attrs.direction === 'backward') {
            const times = Number(repeat.attrs.times ?? 2)
            const clamped = Math.max(2, Math.min(16, Math.round(times)))
            if (!Number.isFinite(times)) throw new Error('MusicXML: invalid repeat count')
            if (times !== clamped) r('approximated', 'repeat count clamped to 2–16')
            const target = node.attrs.location === 'left' ? bars[mi - 1] : bar
            if (target) setField(target, 'repeatEnd', clamped, r)
            else r('dropped', 'backward repeat before first bar')
          }
          const ending = child(node, 'ending')
          if (ending) {
            const nums = (ending.attrs.number ?? '')
              .split(/[, ]+/)
              .filter(Boolean)
              .flatMap((n) => {
                const range = n.split('-').map(Number)
                return range.length === 2
                  ? Array.from(
                      { length: Math.max(0, Math.min(16, range[1]!) - range[0]! + 1) },
                      (_, i) => range[0]! + i,
                    )
                  : range
              })
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 16)
            if (!nums.length) r('dropped', `unsupported ending number ${ending.attrs.number}`)
            else if (ending.attrs.type === 'start') {
              activeEnding = nums
              if (node.attrs.location !== 'right') setField(bar, 'ending', nums, r)
            }
            if (ending.attrs.type === 'stop' || ending.attrs.type === 'discontinue') {
              if (node.attrs.location === 'left' && activeEnding) delete bar.ending
              activeEnding = undefined
            }
          }
          for (const n of node.children)
            if (
              !['repeat', 'ending', 'bar-style', 'segno', 'coda', 'fermata', 'wavy-line'].includes(
                n.name,
              )
            )
              r('dropped', `barline ${n.name}`)
          if (child(node, 'segno')) setField(bar, 'segno', true, r)
          if (child(node, 'coda')) setField(bar, 'coda', true, r)
          if (child(node, 'fermata')) r('dropped', 'barline fermata')
          if (child(node, 'wavy-line')) r('dropped', 'barline wavy-line')
        } else if (!['print'].includes(node.name)) r('dropped', node.name)
      }
      if (measure.attrs.implicit === 'yes' && maxTime > 0 && maxTime < barTicks(meter) - 1e-6) {
        const ticks = Math.max(3, Math.round(maxTime / 3) * 3)
        if (!close(ticks, maxTime)) r('approximated', 'pickup length rounded to notation grid')
        const old = partials.get(mi)
        if (old && old.ticks !== ticks)
          r('approximated', 'conflicting pickup length; longest part used')
        if (!old || old.ticks < ticks) partials.set(mi, { ticks, report: r })
      }
      if (measure.attrs.implicit !== 'yes' && maxTime > 0) {
        const old = early.get(mi)
        if (maxTime < barTicks(meter) - 1e-6 && old !== null) {
          const ticks = Math.max(3, Math.round(maxTime / 3) * 3)
          if (!old || old.ticks < ticks) early.set(mi, { ticks, report: r })
        } else early.set(mi, null)
      }
      // A measure whose notes run past its time signature lasts as long as they do; less
      // than a 64th over is the rounding of the source's divisions (as in tuplets).
      if (noteEnd >= barTicks(meter) + 3 - 1e-6) {
        // an implicit measure is irregular by declaration (our export writes one so)
        // at most the longest bar the format holds (16 whole notes); the rest is cut, reported
        const ticks = Math.min(16 * 192, Math.round(noteEnd / 3) * 3)
        const old = overfull.get(mi)
        if (!old || old.ticks < ticks)
          overfull.set(mi, { ticks, report: r, declared: measure.attrs.implicit === 'yes' })
      }
      if (nextMeter) meter = nextMeter
    }
    rawParts.push(measures)
  }
  for (const [i, e] of early) if (e && !partials.has(i)) partials.set(i, e)
  const applied = new Set<string>()
  for (const change of changes) {
    const key = `${change.index}:${change.field}`
    const old =
      change.index === 0
        ? doc.global[change.field === 'tempo' ? 'bpm' : change.field]
        : bars[change.index]![change.field]
    if (applied.has(key)) {
      if (JSON.stringify(old) !== JSON.stringify(change.value))
        change.report('approximated', `conflicting ${change.field}; first part's value used`)
      continue
    }
    applied.add(key)
    if (change.index === 0)
      Object.assign(doc.global, { [change.field === 'tempo' ? 'bpm' : change.field]: change.value })
    else Object.assign(bars[change.index]!, { [change.field]: change.value })
  }
  for (const [i, p] of overfull) {
    const ticks = barTicks(sectionContexts(doc, doc.sections[0]!)[i]!.timeSig)
    if (p.ticks <= ticks) continue
    bars[i]!.partial = p.ticks
    partials.delete(i)
    if (!p.declared)
      p.report('approximated', `overfull measure lengthened to ${p.ticks} ticks to keep its notes`)
  }
  for (const [i, list] of tempoAt) {
    const sorted = list.sort((a, b) => a.at - b.at)
    const length = sectionContexts(doc, doc.sections[0]!)[i]!.ticks
    const kept = sorted.filter((t) => t.at < length)
    if (kept.length < sorted.length) sorted[0]!.report('dropped', 'tempo change after the bar end')
    if (kept.length) bars[i]!.tempoAt = kept.map((t) => ({ at: t.at, bpm: t.bpm }))
  }
  for (const [i, p] of partials)
    if (p.ticks < barTicks(sectionContexts(doc, doc.sections[0]!)[i]!.timeSig))
      bars[i]!.partial = p.ticks
  // a rit. or accel. where the tempo changes at once: the change plays, the word is shown
  const stepped = (ramp: (typeof ramps)[number]) =>
    ramp.at < 1e-6
      ? ramp.index > 0 && bars[ramp.index]!.tempo !== undefined
      : (tempoAt.get(ramp.index) ?? []).some((t) => close(t.at, Math.round(ramp.at)))
  for (const ramp of ramps)
    if (stepped(ramp))
      ramp.directions.push({
        at: ramp.at,
        staff: ramp.staff,
        voice: '',
        skipGrace: 0,
        marks: { words: [ramp.words] },
        report: ramp.report,
      })
  const gradual = ramps.filter((ramp) => !stepped(ramp))
  const uniqueRamps = gradual.filter(
    (r, i) =>
      gradual.findIndex(
        (other) => other.index === r.index && other.at === r.at && other.type === r.type,
      ) === i,
  )
  for (const ramp of uniqueRamps) {
    const next = bars.findIndex((b, i) => i > ramp.index && b.tempo !== undefined)
    const target = bars[next]?.tempo
    const earlier = uniqueRamps.some(
      (r) => r !== ramp && r.index >= ramp.index && (next < 0 || r.index < next),
    )
    const startBpm = bars
      .slice(0, ramp.index + 1)
      .reduce((bpm, b) => b.tempo ?? bpm, doc.global.bpm)
    if (
      ramp.at === 0 &&
      next > ramp.index &&
      target !== undefined &&
      !earlier &&
      (ramp.type === 'rit' ? target < startBpm : target > startBpm)
    )
      bars[ramp.index]!.ramp = { bpm: target, bars: next - ramp.index }
    else ramp.report('dropped', 'ambiguous rit./accel. without one following bar-start tempo')
  }
  const contexts = sectionContexts(doc, doc.sections[0]!)
  /**
   * A pedal mark keeps its exact time: on an event of any voice that starts then, else
   * inside the voice-1 event sounding then (`pedalAt`, docs/spec/music.md, Schema 4).
   */
  const placePedal = (pedal: Pedal, direction: DirectionMark, track: Track, mi: number) => {
    let at = direction.at
    for (let bi = mi; bi < bars.length; bi++) {
      const length = contexts[bi]!.ticks
      if (at >= length - 1e-6 && bi < bars.length - 1) {
        at -= length
        continue
      }
      const notes = bars[bi]!.notes[track.id]!
      const timed = voicesIn(notes).flatMap((v) => timeVoice(voiceEvents(notes, v)))
      const exact = timed.find((e) => !e.event.grace && close(e.start, at))
      if (exact) {
        exact.event.pedal = mergeMark('pedal', exact.event.pedal, pedal)!
        return
      }
      const inside = timeVoice(voiceEvents(notes, 1)).find(
        (e) => !e.event.grace && e.start < at && at < e.start + e.ticks,
      )
      if (!inside) {
        // a lift at the very end changes nothing: the pedal lifts at the end anyway
        if (pedal === 'up' && bi === bars.length - 1 && at >= length - 1e-6) return
        break
      }
      const offset = Math.round((at - inside.start) * 1e6) / 1e6
      const list = (inside.event.pedalAt ??= [])
      const same = list.find((m) => close(m.at, offset))
      if (same) same.pedal = mergeMark('pedal', same.pedal, pedal)!
      else {
        list.push({ at: offset, pedal })
        list.sort((a, b) => a.at - b.at)
      }
      return
    }
    direction.report('dropped', 'pedal mark after final voice event')
  }
  /**
   * A direction goes on the event of its voice (voice 1 unless it names one) at its time,
   * else on any voice's event at that time, else on its voice's next event (reported).
   */
  const placeDirection = (
    direction: DirectionMark,
    track: Track,
    voiceMap: Map<string, number> | undefined,
    mi: number,
  ) => {
    if (direction.marks.pedal && Object.keys(direction.marks).length === 1)
      return placePedal(direction.marks.pedal, direction, track, mi)
    const voice = direction.voice ? (voiceMap?.get(direction.voice) ?? 1) : 1
    let at = direction.at
    for (let bi = mi; bi < bars.length; bi++) {
      const notes = bars[bi]!.notes[track.id]!
      const events = timeVoice(voiceEvents(notes, voice as VoiceNo))
      let skipGrace = bi === mi ? direction.skipGrace : 0
      let next = events.find((e) => {
        if (e.start < at - 1e-6) return false
        if (skipGrace && e.event.grace && close(e.start, at)) {
          skipGrace--
          return false
        }
        return true
      })
      if (next && !close(next.start, at)) {
        const exact = voicesIn(notes)
          .filter((v) => v !== voice)
          .flatMap((v) => timeVoice(voiceEvents(notes, v)))
          .find((e) => !e.event.grace && close(e.start, at))
        if (exact) next = exact
      }
      if (next) {
        if (!close(next.start, at)) {
          // marks that can change sound are reported apart from mere placement
          const what = direction.marks.pedal
            ? 'pedal mark'
            : direction.marks.tech
              ? 'technique mark'
              : direction.marks.ornAcc !== undefined
                ? 'ornament accidental'
                : 'direction'
          direction.report('approximated', `${what} moved to nearest following voice event`)
        }
        for (const [key, v] of Object.entries(direction.marks)) {
          if (key === 'ornAcc') {
            const orn = next.event.orn as ReadOrnament | undefined
            if (!orn) {
              direction.report('dropped', 'accidental words without an ornament')
              continue
            }
            const field = orn.type === 'mordent' ? 'lower' : 'upper'
            const natural = field === 'lower' ? orn.lowerNatural : orn.upperNatural
            orn[field] = natural! + (v as number)
            orn[field === 'lower' ? 'accLower' : 'accUpper'] = v as 0
            continue
          }
          const before = next.event[key as 'dyn'] as unknown
          // a level and an accent at one event (ff with fz): the level holds on after it
          if (
            key === 'dyn' &&
            before !== undefined &&
            before !== v &&
            isAccentDynamic(before as Dynamic) !== isAccentDynamic(v as Dynamic)
          ) {
            direction.report('approximated', 'level and accent dynamic at one event; level kept')
            if (isAccentDynamic(before as Dynamic)) next.event.dyn = v as Dynamic
            continue
          }
          const merged = mergeMark(key, before, v)
          if (merged === undefined)
            direction.report('approximated', `colliding ${key}; last mark used`)
          Object.assign(next.event, { [key]: merged ?? v })
        }
        return
      }
      at -= contexts[bi]!.ticks
    }
    direction.report('dropped', 'direction after final voice event')
  }
  parts.forEach((part, pi) =>
    rawParts[pi]!.forEach((data, mi) => {
      const length = contexts[mi]!.ticks
      for (const [lane, track] of part.tracks) {
        const voices = data.notes.get(lane) ?? new Map<number, RawNote[]>()
        silencePlaceholders(voices, data.report)
        const events = [1, ...[...voices.keys()].filter((v) => v !== 1).sort()].flatMap((v) =>
          normalizeVoice(voices.get(v) ?? [], length, v, data.report),
        )
        bars[mi]!.notes[track.id] = events
      }
    }),
  )
  parts.forEach((part, pi) =>
    rawParts[pi]!.forEach((data, mi) => {
      for (const direction of data.directions) {
        const lanes = part.lanes.get(direction.staff)
        if (!lanes) {
          direction.report('dropped', 'direction on missing staff')
          continue
        }
        // The levels apply to every instrument of a percussion staff, other marks to its
        // first lane; the sustain pedal is the instrument's, so it applies to every staff.
        const { pedal, ...rest } = direction.marks
        lanes.forEach((lane, li) => {
          const marks = Object.fromEntries(
            Object.entries(rest).filter(
              ([key]) => !li || ['dyn', 'hairpin', 'hairpinText'].includes(key),
            ),
          ) as DirectionMark['marks']
          if (Object.keys(marks).length)
            placeDirection(
              { ...direction, marks },
              part.tracks.get(lane)!,
              data.voices.get(lane),
              mi,
            )
        })
        if (pedal)
          for (const staff of part.staves) {
            const lane = part.lanes.get(staff)![0]!
            if (lane !== staff) continue
            placeDirection(
              {
                ...direction,
                marks: { pedal },
                ...(staff === direction.staff ? {} : { voice: '', skipGrace: 0 }),
              },
              part.tracks.get(lane)!,
              data.voices.get(lane),
              mi,
            )
          }
      }
    }),
  )
  for (const bar of bars) bar.chords?.sort((a, b) => a.beat - b.beat)
  // a staff's clef is kept where the clef chosen from the notes would differ (Tracks › Clef)
  for (const part of parts)
    for (const [staff, clef] of part.clefs) {
      const track = part.tracks.get(staff)
      const chosen = track && trackClef(doc, track.id)
      if (track && chosen !== 'percussion' && chosen !== clef) track.clef = clef
    }
  // the mix only: notes and instruments are already final (Default import mix)
  const mix =
    options.defaultMix === false
      ? []
      : applyImportMix(
          parts.map((part) => ({ name: part.name, tracks: [...part.tracks.values()] })),
        )
  // Validate against the native schema and choose its canonical schema version.
  const normalized = parseMusicFile(serialize(doc))
  return { doc: normalized, report, mix }
}
