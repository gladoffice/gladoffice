// SPDX-License-Identifier: Apache-2.0
/** Score assembly: source-order parts, staff-local voices and shared bar context. */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  barTicks,
  DRUM_PRESETS,
  defaultMaster,
  defaultMix,
  defaultParams,
  eventPitches,
  sectionContexts,
  loosePair,
  voiceEvents,
  voicesIn,
  type Bar,
  type MusicDoc,
  type TimeSig,
  type Track,
} from '../model'
import {
  BAR_END,
  asDirection,
  finishKept,
  keepInBar,
  keepMarks,
  keptAttributes,
  keptBarline,
  keptOther,
  placeClefs,
  type ClefChange,
} from './musicxml-keep'
import { MAX_BARS, MAX_TRACKS, parseMusicFile, serialize } from '../file'
import { applyImportMix } from './import-mix'
import { parseKey } from '../theory'
import { MAX_TRANSPOSE, moveChord } from '../written-key'
import { trackClef } from '../tracks'
import { finishImportedLyrics } from '../lyric-versions'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { percussionPreset } from './gm'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'
import { readIdentification } from './musicxml-meta'
import { importedTitle } from '../file-meta'
import {
  appendChord,
  close,
  normalizeVoice,
  readNote,
  silenceCues,
  silencePlaceholders,
  SLIP,
  type Lost,
  type RawNote,
  type Report,
} from './musicxml-notes'
import { closeOpenHairpins, directionPlacer, dropOpenSlurs } from './musicxml-place'
import {
  keyShift,
  readDirection,
  readHarmony,
  readKey,
  readSound,
  readTime,
  type DirectionMark,
  type DirectionResult,
} from './musicxml-directions'
import { LONGEST_BAR, splitLongMeasures } from './musicxml-split'
import { readTabs } from './musicxml-tab'
import { keepChosenStrings } from '../tab'
import { placeRamps, type RampWord, type RestoreWord } from './musicxml-tempo'
import {
  WOODBLOCK_KEY,
  assignVoices,
  bracedParts,
  firstClefs,
  isOurPart,
  laneInstrument,
  laneOf,
  percussionOf,
  presetForPart,
  sungWord,
  type SourcePart,
} from './musicxml-parts'

interface MeasureData {
  notes: Map<string, Map<number, RawNote[]>>
  directions: DirectionMark[]
  report: Report
  /** the source voice → our voice of each lane in this measure */
  voices: Map<string, Map<string, number>>
}
interface Change {
  index: number
  field: 'key' | 'timeSig' | 'tempo'
  value: string | TimeSig | number
  report: Report
}

/** A transposing part's tracks, or one staff's, keep how far they sound from where they are written. */
function keepTranspose(part: SourcePart, semitones: number, staff?: string): void {
  for (const lane of staff ? (part.lanes.get(staff) ?? []) : part.tracks.keys()) {
    const track = part.tracks.get(lane)
    if (!track || DRUM_PRESETS.includes(track.instrument.preset)) continue
    if (semitones) track.transpose = semitones
    else delete track.transpose
  }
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
  const tooManyTracks = () =>
    new Error(`MusicXML exceeds ${MAX_TRACKS} tracks; split the score before importing.`)
  if (definitions.length > MAX_TRACKS) throw tooManyTracks()
  const checkMeasures = (measures: Xml[]) => {
    if (measures.length > MAX_BARS)
      throw new Error(`MusicXML exceeds ${MAX_BARS} measures; split the score before importing.`)
    return measures
  }
  const timewise = checkMeasures(children(root, 'measure'))
  const ids = definitions.map((p) => p.attrs.id)
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    throw new Error('MusicXML: part IDs must be present and unique')
  if (!definitions.length) throw new Error('MusicXML: part-list has no score parts')
  const sourcePartIds =
    root.name === 'score-partwise'
      ? children(root, 'part')
      : timewise.flatMap((m) => children(m, 'part'))
  if (sourcePartIds.some((p) => !ids.includes(p.attrs.id)))
    throw new Error('MusicXML: part is missing from part-list')
  let trackCount = 0
  const parts: SourcePart[] = definitions.map((definition) => {
    const id = definition.attrs.id!
    const measures =
      root.name === 'score-partwise'
        ? checkMeasures(
            children(
              children(root, 'part').find((p) => p.attrs.id === id),
              'measure',
            ),
          )
        : timewise.map((m) => ({
            ...m,
            children: children(m, 'part').find((p) => p.attrs.id === id)?.children ?? [],
          }))
    const name = value(definition, 'part-name').replace(/\s+/g, ' ').trim() || id
    const { tabs, linked } = readTabs(measures, (i, what) =>
      reporter(name, measures[i], i)('dropped', what),
    )
    const staves = new Set<string>(['1'])
    /** lanes by staff in order of appearance; a staff's pitched lane comes first */
    const used = new Map<string, Set<string>>()
    let words = false
    for (const m of measures) {
      for (const staff of descendants(m, 'staff')) staves.add(value(staff))
      for (const count of descendants(m, 'staves')) {
        const n = Number(value(count))
        if (!Number.isInteger(n) || n < 1 || n > MAX_TRACKS)
          throw new Error(`MusicXML: staves must be a whole number from 1 to ${MAX_TRACKS}.`)
        for (let s = 1; s <= n; s++) staves.add(String(s))
      }
      for (const n of descendants(m, 'note')) {
        words ||= sungWord(n)
        if (!child(n, 'pitch') && !child(n, 'unpitched')) continue
        const staff = value(n, 'staff') || '1'
        const lanes = used.get(staff) ?? new Set<string>()
        used.set(staff, lanes)
        lanes.add(laneOf(n, staff))
      }
    }
    const staffList = [...staves]
      .filter((s) => s && !linked.has(s))
      .sort((a, b) => Number(a) - Number(b))
    const lanes = new Map(
      staffList.map((staff) => {
        const list = [...(used.get(staff) ?? [])]
        const unpitched = list.filter((l) => l !== staff)
        // a staff with only unpitched notes needs no pitched lane
        const lanes = unpitched.length && !list.includes(staff) ? unpitched : [staff, ...unpitched]
        trackCount += lanes.length
        if (trackCount > MAX_TRACKS) throw tooManyTracks()
        return [staff, lanes] as const
      }),
    )
    return {
      id,
      name,
      preset: presetForPart(definition, words),
      measures,
      staves: staffList,
      lanes,
      percussion: percussionOf(definition),
      tracks: new Map(),
      voices: new Map(),
      lastLane: new Map(),
      clefs: firstClefs(measures),
      tabs,
      ours: isOurPart(measures),
    }
  })
  const split = splitLongMeasures(
    parts.map((part) => part.measures),
    (mi, count) => {
      const part = parts.find((p) => p.measures[mi])!
      const what = `measure longer than 16 whole notes split into ${count} bars`
      reporter(part.name, part.measures[mi], mi)('approximated', what)
    },
  )
  for (const [i, part] of parts.entries()) part.measures = checkMeasures(split[i]!.measures)
  const title = importedTitle(
    importedTitle(value(child(root, 'work'), 'work-title'), '') ||
      importedTitle(value(root, 'movement-title'), '') ||
      options.title,
    'Score',
  )
  const bars: Bar[] = Array.from(
    { length: Math.max(...parts.map((p) => p.measures.length)) },
    () => ({ notes: {} }),
  )
  if (!bars.length) throw new Error('MusicXML: score has no measures')
  const doc: MusicDoc = {
    format: 'gladmusic',
    schema: 2,
    meta: { title, ...readIdentification(root) },
    global: { bpm: 100, key: 'C major', timeSig: [4, 4] },
    seed: 1,
    sections: [{ id: 'score', name: cutText(title, 80), bars }],
    form: ['score'],
    tracks: [],
    master: defaultMaster(),
  }
  /** unpitched lanes played by the woodblock fallback, reported at their first note */
  const woodblockLanes = new Map<string, string>()
  const braced = bracedParts(child(root, 'part-list'))
  for (const part of parts)
    for (const staff of part.staves) {
      const lanes = part.lanes.get(staff)!
      const brace = part.ours ? braced.get(part.id) : undefined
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
          name: cutText(name, 80),
          kind: 'notes',
          instrument: { preset, params: defaultParams(preset) },
          mix: defaultMix(),
          // the staves of one part, or our braced parts, are one grand staff (editor.md,
          // cross-staff slurs); another program's brace also joins a family (horns, strings)
          ...((part.staves.length > 1 || brace) && lane === staff
            ? { part: (brace ?? part.id).slice(0, 64) }
            : {}),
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
  /** measures whose notes or forwards run past the time signature: the longest part's length */
  const overfull = new Map<number, { ticks: number; report: Report; declared: boolean }>()
  /** the notes past the longest bar, by measure and part name: a report tells parts by name */
  const leftOut = new Map<string, { notes: number; report: Report }>()
  const ramps: (RampWord & { words: string; staff: string; directions: DirectionMark[] })[] = []
  /** the bars whose jump words say "al Fine" */
  const alFine: { index: number; report: Report }[] = []
  const restores: RestoreWord[] = []
  /** mid-bar tempo changes by bar */
  const tempoAt = new Map<number, { at: number; bpm: number; report: Report }[]>()
  /** each part's clefs after its staves' first */
  const clefChanges: ClefChange[][] = []
  const setField = (bar: Bar, field: keyof Bar, v: unknown, r: Report) => {
    if (bar[field] !== undefined && JSON.stringify(bar[field]) !== JSON.stringify(v)) {
      r('approximated', `conflicting ${field}; first part's value used`)
      return
    }
    Object.assign(bar, { [field]: v })
  }
  /** the track of a part's staff: its first lane's, else the part's first */
  const staffTrack = (part: SourcePart, staff: string) =>
    (part.tracks.get(part.lanes.get(staff)?.[0] ?? '') ?? [...part.tracks.values()][0]!).id
  for (const [pi, part] of parts.entries()) {
    const measures: MeasureData[] = []
    /** staves whose first clef the score took (Tracks › Clef) */
    const seenClefs = new Set<string>()
    const laterClefs: ClefChange[] = []
    clefChanges.push(laterClefs)
    let divisions = 1,
      meter: TimeSig = [4, 4]
    /** semitones the part sounds from where it is written, '' for every staff without its own */
    const transposes = new Map<string, number>()
    const transposeOf = (staff: string) => transposes.get(staff) ?? transposes.get('') ?? 0
    /** the key as written, in fifths, and the concert key it is, '' as above */
    const keys = new Map<string, { fifths: number; concert: string }>()
    const keyOf = (staff: string) =>
      keys.get(staff) ?? keys.get('') ?? { fifths: 0, concert: 'C major' }
    /** staves whose text crescendo has dashes still running, and their number */
    const openDashes = new Map<string, string>()
    /** the dashes started and not stopped yet, `staff:number`, whatever their words */
    const startedDashes = new Set<string>()
    /** staves whose rit. or accel. has dashes still running */
    const rampDashes = new Map<string, { ramp: RampWord; number: string }>()
    /** a trill whose wavy line is open, by staff: where its note ends */
    const openWavy = new Map<string, { measure: number; end: number; tied: boolean }>()
    let activeEnding: number[] | undefined
    /** the bars this part starts or ends a repeat on: every part repeats the same barlines */
    const repeatStarts = new Set<number>()
    const repeatEnds = new Set<number>()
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
      silenceCues(measure, r)
      const laneOfNote = assignVoices(part, measure, data.voices)
      if (activeEnding) setField(bar, 'ending', [...activeEnding], r)
      const sourceEnd = split[pi]!.ticks[mi]!
      let cursor = 0,
        maxTime = 0
      /** the alteration of each letter and octave so far in the measure, by staff */
      const accidentals = new Map<string, number>()
      const keyAlter = (staff: string, letter: string) => {
        const { fifths } = keyOf(staff)
        const order = fifths >= 0 ? 'FCGDAEB' : 'BEADGCF'
        const count = Math.min(7, Math.abs(fifths))
        return order.slice(0, count).includes(letter) ? Math.sign(fifths) : 0
      }
      let nextMeter: TimeSig | undefined
      const last = new Map<string, RawNote>()
      const previousNode = new Map<string, Xml>()
      const openTuplets = new Map<string, Set<string>>()
      const keep = (staff: string, at: number, node: Xml, what: string[] = []) =>
        keepInBar(bars, mi, staffTrack(part, staff), at, node, what, r)
      /** a direction's lost types and sound, as written (Kept MusicXML elements) */
      const keepLost = (node: Xml, lost: Lost[], at: number, staff: string) => {
        const voice = value(node, 'voice')
        const ours = voice
          ? (data.voices.get(part.lanes.get(staff)?.[0] ?? staff)?.get(voice) ?? 1)
          : undefined
        for (const { path, what } of lost)
          keep(
            staff,
            at,
            path[0]!.name === 'sound' ? path[0]! : asDirection(node, path, ours),
            what,
          )
      }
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
        const stops = result.dashesStop
        // MuseScore can write a line's stop under another number than its start: a stop that
        // nothing started ends the crescendo that is open
        const orphan = stops !== undefined && !startedDashes.delete(`${staff}:${stops}`)
        if (stops && openDashes.has(staff) && (orphan || openDashes.get(staff) === stops)) {
          openDashes.delete(staff)
          result.marks.push({
            at,
            staff,
            voice: '',
            skipGrace: 0,
            marks: { hairpin: 'end' },
            report: r,
          })
        } else if (stops && rampDashes.get(staff)?.number === stops) {
          rampDashes.get(staff)!.ramp.stop = { index: mi, at }
          rampDashes.delete(staff)
        }
        // the tempo of `<sound tempo>` with words that restore one, or with a shown rit. or
        // accel., is set only where it does not play already
        const restoring =
          (result.restore || result.shown) && result.tempo !== undefined && (mi > 0 || at > 1e-6)
        if (result.restore || restoring)
          restores.push({
            index: mi,
            at,
            ...(result.restore ? { kind: result.restore } : {}),
            ...(restoring ? { bpm: result.tempo } : {}),
          })
        if (restoring) delete result.tempo
        if (result.dashesStart) startedDashes.add(`${staff}:${result.dashesStart}`)
        for (const mark of result.marks)
          if (mark.marks.hairpinText?.dashes) openDashes.set(mark.staff, result.dashesStart ?? '1')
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
        if (result.ramp) {
          const ramp = {
            index: mi,
            at,
            type: result.ramp,
            ...(result.rampFactor ? { factor: result.rampFactor } : {}),
            report: r,
            words: result.rampWords ?? result.ramp,
            staff,
            directions: data.directions,
          }
          ramps.push(ramp)
          if (result.dashesStart) rampDashes.set(staff, { ramp, number: result.dashesStart })
        }
        for (const [key, v] of Object.entries(result.fields)) setField(bar, key as keyof Bar, v, r)
        if (result.alFine) alFine.push({ index: mi, report: r })
      }
      for (const node of measure.children) {
        if (node.name === 'attributes') {
          if (child(node, 'divisions')) {
            divisions = number(node, 'divisions')
            if (!(divisions > 0)) throw new Error('MusicXML: divisions must be positive')
          }
          // the transpose comes after the key in the element, but the key it writes is a written one
          for (const trans of children(node, 'transpose')) {
            const staff = trans.attrs.number ?? ''
            const transpose = number(trans, 'chromatic') + 12 * number(trans, 'octave-change')
            const before = transposeOf(staff)
            if (!staff) transposes.clear()
            transposes.set(staff, transpose)
            // the part keeps its first one (format-ops.md, Tracks › Written key)
            if (mi === 0 && cursor < 1e-6 && Math.abs(transpose) <= MAX_TRANSPOSE)
              keepTranspose(part, Math.round(transpose), staff || undefined)
            else if (transpose !== before)
              r('approximated', 'transposing instrument converted to sounding MIDI pitches')
          }
          for (const key of children(node, 'key')) {
            // the score's key is the concert key: a transposing part's written key moves with it
            const staff = key.attrs.number ?? ''
            const fifths = Math.max(-7, Math.min(7, Math.round(number(key, 'fifths'))))
            const concert = readKey(key, r, keyShift(fifths, transposeOf(staff || '1')))
            if (!staff) keys.clear()
            keys.set(staff, { fifths, concert })
            addChange('key', concert)
          }
          for (const time of children(node, 'time')) {
            const newMeter = readTime(time, r)
            if (cursor > 1e-6) nextMeter = newMeter
            else meter = newMeter
            addChange('timeSig', newMeter)
          }
          const multiple = descendants(node, 'multiple-rest')[0]
          if (multiple && Number(value(multiple)) > part.measures.length - mi)
            r('dropped', 'multiple-measure rest missing underlying measures')
          const at = cursor
          for (const kept of keptAttributes(node, seenClefs, (staff, clef, written) =>
            // a second clef where the piece starts is the staff's first
            clef && mi === 0 && at < 1e-6
              ? part.clefs.set(staff, clef)
              : laterClefs.push({ staff, measure: mi, at, clef, node: written, report: r }),
          ))
            keep(kept.staff, cursor, kept.node, kept.what)
        } else if (node.name === 'backup' || node.name === 'forward') {
          const move =
            ((node.name === 'backup' ? -1 : 1) * number(node, 'duration') * 48) / divisions
          cursor += move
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
          const transpose = transposeOf(staff)
          const raw = readNote(
            node,
            divisions,
            transpose,
            keyShift(keyOf(staff).fifths, transpose),
            r,
            barTicks(meter),
            (letter, octave) =>
              accidentals.get(`${staff}:${letter}${octave}`) ?? keyAlter(staff, letter),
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
        } else if (node.name === 'direction') {
          const at = cursor + (number(node, 'offset') * 48) / divisions
          const result = readDirection(node, at, r, part.ours)
          direction(result, at)
          keepLost(node, result.lost, at, result.staff ?? '1')
        } else if (node.name === 'sound') {
          const result: DirectionResult = { marks: [], lost: [], fields: {} }
          readSound(node, result, r)
          keepLost(node, result.lost, cursor, '1')
          const marks = {
            ...(result.pedal ? { pedal: result.pedal } : {}),
            ...(result.heard === undefined ? {} : { soundLevel: result.heard }),
          }
          if (Object.keys(marks).length)
            result.marks.push({
              at: cursor,
              staff: '1',
              voice: '',
              skipGrace: 0,
              marks,
              report: r,
              ...(result.heard === undefined ? {} : { heard: result.heard }),
            })
          direction(result, cursor)
        } else if (node.name === 'harmony') {
          const at = cursor + (number(node, 'offset') * 48) / divisions
          const rawBeat = 1 + at / (192 / meter[1])
          const beat = Math.max(1, Math.min(meter[0], Math.round(rawBeat)))
          if (!close(rawBeat, beat))
            r('approximated', 'off-beat harmony rounded to nearest whole beat')
          const written = readHarmony(node, r)
          const staff = value(node, 'staff') || '1'
          const transpose = transposeOf(staff)
          const { fifths, concert } = keyOf(staff)
          // the symbols move with the notes; an octave leaves them as written
          const symbol =
            written && transpose % 12
              ? moveChord(written, keyShift(fifths, transpose), transpose, parseKey(concert)!)
              : written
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
            const at = node.attrs.location === 'left' ? mi : mi + 1
            const target = bars[at]
            if (repeatStarts.has(at))
              r('approximated', 'two forward repeats on one bar; one is lost')
            else if (target) setField(target, 'repeatStart', true, r)
            else r('dropped', 'forward repeat after final bar')
            repeatStarts.add(at)
          }
          if (repeat?.attrs.direction === 'backward') {
            const times = Number(repeat.attrs.times ?? 2)
            const clamped = Math.max(2, Math.min(16, Math.round(times)))
            if (!Number.isFinite(times)) throw new Error('MusicXML: invalid repeat count')
            if (times !== clamped) r('approximated', 'repeat count clamped to 2–16')
            const at = node.attrs.location === 'left' ? mi - 1 : mi
            const target = bars[at]
            if (repeatEnds.has(at))
              r('approximated', 'two backward repeats on one bar; one is lost')
            else if (target) setField(target, 'repeatEnd', clamped, r)
            else r('dropped', 'backward repeat before first bar')
            repeatEnds.add(at)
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
          if (child(node, 'segno')) setField(bar, 'segno', true, r)
          if (child(node, 'coda')) setField(bar, 'coda', true, r)
          // a barline crosses every staff of its part
          const kept = keptBarline(node)
          if (kept)
            for (const staff of part.staves)
              keep(staff, { start: 0, end: BAR_END, here: cursor }[kept.at], kept.node, kept.what)
        } else if (!['print'].includes(node.name)) {
          const kept = keptOther(node, measure)
          keep(kept.staff, cursor, kept.node, [node.name])
        }
      }
      if (measure.attrs.implicit === 'yes' && sourceEnd > 0 && sourceEnd < barTicks(meter) - 1e-6) {
        const ticks = Math.max(3, Math.round(sourceEnd / 3) * 3)
        if (!close(ticks, sourceEnd)) r('approximated', 'pickup length rounded to notation grid')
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
      // Less than a 64th over is the rounding of the source's divisions (as in tuplets).
      if (sourceEnd >= barTicks(meter) + 3 - 1e-6) {
        // an implicit measure is irregular by declaration (our export writes one so)
        // at most the longest bar the format holds; the rest is cut, and said
        const ticks = Math.min(LONGEST_BAR, Math.round(sourceEnd / 3) * 3)
        const cut = [...data.notes.values()]
          .flatMap((voices) => [...voices.values()].flat())
          // a grace note takes no time, so it stays in the bar
          .filter((n) => !n.event.grace && n.start > LONGEST_BAR - SLIP)
          .reduce((sum, n) => sum + eventPitches(n.event).length, 0)
        const key = `${mi}:${part.name}`
        if (cut) leftOut.set(key, { notes: cut + (leftOut.get(key)?.notes ?? 0), report: r })
        const old = overfull.get(mi)
        if (!old || old.ticks < ticks)
          overfull.set(mi, {
            ticks,
            report: r,
            declared: !!cut || measure.attrs.implicit === 'yes',
          })
      }
      if (nextMeter) meter = nextMeter
    }
    rawParts.push(measures)
  }
  for (const { notes, report: r } of leftOut.values())
    r('dropped', `${notes} notes past the longest bar (16 whole notes) left out`)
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
  for (const [i, p] of partials)
    if (p.ticks < barTicks(sectionContexts(doc, doc.sections[0]!)[i]!.timeSig))
      bars[i]!.partial = p.ticks
  // after the partial bars' lengths: a tempo after a pickup's last note lies past its end
  for (const [i, list] of tempoAt) {
    const sorted = list.sort((a, b) => a.at - b.at)
    const length = sectionContexts(doc, doc.sections[0]!)[i]!.ticks
    const kept = sorted.filter((t) => t.at < length)
    if (kept.length < sorted.length) sorted[0]!.report('dropped', 'tempo change after the bar end')
    if (kept.length) bars[i]!.tempoAt = kept.map((t) => ({ at: t.at, bpm: t.bpm }))
  }
  const contexts = sectionContexts(doc, doc.sections[0]!)
  // a rit. or accel. where the tempo changes at once: the change plays, the word is shown;
  // a word at a bar's end (after a pickup's last note) stands at the next bar's start
  const stepped = (ramp: (typeof ramps)[number]) => {
    const atEnd = ramp.at >= contexts[ramp.index]!.ticks - 1e-6 && ramp.index + 1 < bars.length
    const [index, at] = atEnd ? [ramp.index + 1, 0] : [ramp.index, ramp.at]
    return at < 1e-6
      ? index > 0 && bars[index]!.tempo !== undefined
      : (bars[index]!.tempoAt ?? []).some((t) => close(t.at, Math.round(at)))
  }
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
  placeRamps(
    bars,
    contexts.map((c) => c.ticks),
    doc.global.bpm,
    // one per place and kind: each staff of a part may write it
    gradual.filter(
      (r, i) =>
        gradual.findIndex(
          (other) => other.index === r.index && close(other.at, r.at) && other.type === r.type,
        ) === i,
    ),
    restores,
  )
  const placeDirection = directionPlacer(bars, contexts)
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
  parts.forEach((part, pi) => {
    // a staff that writes no dynamic hears its part's (`<sound dynamics>` is the instrument's)
    const written = new Set(
      rawParts[pi]!.flatMap((data) =>
        data.directions.filter((d) => d.marks.dyn || d.marks.hairpin).map((d) => d.staff),
      ),
    )
    const silent = () => {}
    for (const [mi, data] of rawParts[pi]!.entries())
      for (const direction of data.directions)
        for (const staff of part.staves)
          if (direction.heard !== undefined && staff !== direction.staff && !written.has(staff))
            for (const lane of part.lanes.get(staff)!)
              placeDirection(
                {
                  ...direction,
                  staff,
                  voice: '',
                  skipGrace: 0,
                  marks: { soundLevel: direction.heard },
                  report: silent,
                },
                part.tracks.get(lane)!,
                data.voices.get(lane),
                mi,
              )
  })
  parts.forEach((part, pi) =>
    rawParts[pi]!.forEach((data, mi) => {
      for (const direction of data.directions) {
        const lanes = part.lanes.get(direction.staff)
        if (!lanes) {
          const first = [...part.tracks.values()][0]!
          keepMarks(bars, direction, Object.keys(direction.marks), mi, first.id, undefined, [
            'direction on missing staff',
          ])
          continue
        }
        // The levels apply to every instrument of a percussion staff, other marks to its
        // first lane; the sustain pedal is the instrument's, so it applies to every staff.
        const { pedal, ...rest } = direction.marks
        lanes.forEach((lane, li) => {
          const marks = Object.fromEntries(
            Object.entries(rest).filter(
              ([key]) => !li || ['dyn', 'hairpin', 'hairpinText', 'soundLevel'].includes(key),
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
  // "al Fine" is the jump with a Fine bar before it, ending the score (Marks left open at the end)
  for (const { index, report: r } of alFine)
    if (index !== bars.length - 1 || !bars.slice(0, index).some((bar) => bar.fine))
      r('dropped', 'al Fine text; requires a separate Fine mark')
  closeOpenHairpins(bars, report)
  // a two-note tremolo whose second note is not in its voice and bar plays as written
  for (const bar of bars)
    for (const events of Object.values(bar.notes))
      for (const voice of voicesIn(events)) {
        const own = voiceEvents(events, voice)
        own.forEach((event, i) => {
          if (!loosePair(own, i)) return
          delete event.trem
          report.push({ kind: 'dropped', what: 'two-note tremolo without its second note' })
        })
      }
  // a staff's bass, alto or tenor clef is kept, a treble clef where the clef chosen from the
  // notes would differ (Tracks › Clef)
  for (const part of parts)
    for (const [staff, clef] of part.clefs) {
      const track = part.tracks.get(staff)
      const chosen = track && trackClef(doc, track.id)
      if (track && chosen !== 'percussion' && (clef !== 'treble' || chosen !== clef))
        track.clef = clef
    }
  for (const part of parts)
    for (const [staff, tab] of part.tabs) {
      const track = part.tracks.get(staff)
      if (!track) continue
      track.tab = tab
      keepChosenStrings(doc, track)
    }
  parts.forEach((part, pi) =>
    placeClefs(
      part,
      clefChanges[pi]!,
      bars,
      contexts.map((c) => c.ticks),
    ),
  )
  // the mix only: notes and instruments are already final (Default import mix)
  const mix =
    options.defaultMix === false
      ? []
      : applyImportMix(
          parts.map((part) => ({ name: part.name, tracks: [...part.tracks.values()] })),
        )
  // one lyric version per language (format-ops.md, Lyric versions)
  finishImportedLyrics(doc)
  finishKept(
    bars,
    contexts.map((c) => c.ticks),
    doc.tracks.map((t) => t.id),
  )
  // Validate against the native schema and choose its canonical schema version.
  const normalized = parseMusicFile(serialize(doc))
  dropOpenSlurs(normalized, report)
  return { doc: normalized, report, mix }
}
