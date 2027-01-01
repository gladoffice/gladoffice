// SPDX-License-Identifier: Apache-2.0
/** Standard MIDI File import and export (docs/spec/music.md, Interchange › MIDI). */
import { arrange } from '../arrange'
import { checkScore } from '../check'
import {
  BPM_RANGE,
  DRUM_PRESETS,
  barTicks,
  defaultMaster,
  defaultMix,
  defaultParams,
  presetGroup,
  timeVoice,
  voiceEvents,
  voicesIn,
  type InstrumentPreset,
  type MusicDoc,
  type TimeSig,
  type Track,
} from '../model'
import { respell } from '../context-spelling'
import { applyImportMix, type MixUnit } from './import-mix'
import {
  lostClefs,
  lostCurves,
  lostTabs,
  type ImportOptions,
  type ImportResult,
  type InterchangeNote,
} from './report'
import { cutText } from '@gladoffice/platform/cut-text'
import { writableText } from '@gladoffice/gladformat/metadata'
import { GM_NAMES, drumKeyForPreset, presetForProgram, programForPreset } from './gm'
import {
  attachPedal,
  midiBarAt,
  notateMidi,
  type MidiBar,
  type MidiNote,
  type PedalMark,
} from './midi-notes'
import {
  midiMeta,
  midiText,
  readMidi,
  uintBytes,
  writeMidi,
  type MidiEvent,
  type WireEvent,
} from './midi-smf'

const MAJOR_KEYS = [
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
const MINOR_KEYS = [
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
const valueOf = (bytes: Uint8Array) => bytes.reduce((n, b) => n * 256 + b, 0)
/** Notes a file may hold: each costs about 1.2 KB once notated, and a few MB of MIDI can carry millions. */
const MAX_MIDI_NOTES = 200_000
/** the score format's */
const MAX_TRACKS = 64
/** GM Pizzicato Strings, zero-based */
const PIZZICATO = 45
function keyOf(data: Uint8Array): string | undefined {
  const fifths = data[0]! > 127 ? data[0]! - 256 : data[0]!
  if (fifths < -7 || fifths > 7 || data[1]! > 1) return undefined
  return `${(data[1] ? MINOR_KEYS : MAJOR_KEYS)[fifths + 7]} ${data[1] ? 'minor' : 'major'}`
}
function keyBytes(key: string): number[] | undefined {
  const [tonic, mode] = key.split(' ')
  if (mode !== 'major' && mode !== 'minor') return undefined
  const index = (mode === 'minor' ? MINOR_KEYS : MAJOR_KEYS).indexOf(tonic!)
  return index < 0 ? undefined : [(index - 7) & 255, mode === 'minor' ? 1 : 0]
}

/**
 * A channel's notes by the instrument its programs name, in the order they come in. Tremolo and
 * pizzicato strings (GM 44, 45) are how a bowed part plays, not another instrument.
 */
function byInstrument(notes: MidiNote[]): MidiNote[][] {
  const groups = new Map<InstrumentPreset, MidiNote[]>()
  let preset: InstrumentPreset | undefined
  for (const note of notes) {
    const technique = note.program === 44 || note.program === PIZZICATO
    if (!technique || !preset || presetGroup(preset) !== 'bowed')
      preset = presetForProgram(note.program, 0)
    const group = groups.get(preset)
    if (group) group.push(note)
    else groups.set(preset, [note])
  }
  return [...groups.values()]
}

/** The pedal's marks, each press with its lift, that hold one of `notes`. */
function pedalUnder(marks: PedalMark[], notes: MidiNote[]): PedalMark[] {
  const presses: PedalMark[][] = []
  for (const mark of marks) {
    const press = presses.at(-1)
    if (press?.at(-1)!.down) press.push(mark)
    else if (mark.down) presses.push([mark])
  }
  return presses
    .filter((press) => {
      const last = press.at(-1)!
      const until = last.down ? Infinity : last.at
      return notes.some((note) => note.start < until && note.end > press[0]!.at)
    })
    .flat()
}

/** A score from a Standard MIDI File, type 0 or 1. */
export function importMidi(bytes: Uint8Array, options: ImportOptions = {}): ImportResult {
  const file = readMidi(bytes)
  const report: InterchangeNote[] = []
  const pending: { at: number; note: InterchangeNote }[] = []
  const sourceName = (track: number) => file.names[track] || `Track ${track + 1}`
  const add = (
    event: Pick<MidiEvent, 'at' | 'track'>,
    kind: InterchangeNote['kind'],
    what: string,
  ) =>
    pending.push({
      at: (event.at * 48) / file.ppq,
      note: { kind, part: sourceName(event.track), what },
    })
  const once = new Set<string>()
  const dropOnce = (event: MidiEvent, id: string, what: string) => {
    const key = `${event.track}:${id}`
    if (!once.has(key)) {
      once.add(key)
      add(event, 'dropped', what)
    }
  }
  const programs = Array<number>(16).fill(0)
  interface Part {
    source: number
    channel: number
    notes: MidiNote[]
  }
  const parts = new Map<string, Part>()
  const active = new Map<string, { note: MidiNote; source: number }[]>()
  const pedals = new Map<number, PedalMark[]>()
  let noteCount = 0
  for (const event of file.events) {
    const at = (event.at * 48) / file.ppq
    const channel = event.status & 15,
      kind = event.status & 0xf0
    const [a = 0, b = 0] = event.data
    if (event.status === 255) {
      if (![3, 47, 0x51, 0x58, 0x59].includes(event.meta!))
        dropOnce(
          event,
          `meta:${event.meta}`,
          `MIDI meta event 0x${event.meta!.toString(16)} is not represented`,
        )
    } else if (event.status === 0xf0 || event.status === 0xf7)
      dropOnce(event, 'sysex', 'sysex messages skipped')
    else if (kind === 0xc0) programs[channel] = a
    else if (kind === 0x90 && b > 0) {
      if (++noteCount > MAX_MIDI_NOTES)
        throw new Error('MIDI has more than 200,000 notes; split the file before importing.')
      const id = `${event.track}:${channel}`
      let part = parts.get(id)
      if (!part) {
        part = { source: event.track, channel, notes: [] }
        parts.set(id, part)
      }
      const note: MidiNote = {
        start: at,
        end: at,
        pitch: a,
        vel: Math.round((b / 127) * 100) / 100,
        program: programs[channel]!,
      }
      part.notes.push(note)
      const key = `${channel}:${a}`,
        queue = active.get(key) ?? []
      queue.push({ note, source: event.track })
      active.set(key, queue)
    } else if (kind === 0x80 || (kind === 0x90 && !b)) {
      const queue = active.get(`${channel}:${a}`),
        on = queue?.shift()
      if (on) on.note.end = at
      else add(event, 'dropped', `unmatched note off for pitch ${a}`)
    } else if (kind === 0xb0 && a === 64) {
      const marks = pedals.get(channel) ?? []
      marks.push({ at, down: b >= 64 })
      pedals.set(channel, marks)
    } else if (kind === 0xb0)
      dropOnce(event, 'controllers', 'controllers other than sustain CC64 dropped')
    else if (kind === 0xe0) dropOnce(event, 'bend', 'pitch bend dropped')
    else if (kind === 0xa0 || kind === 0xd0) dropOnce(event, 'aftertouch', 'aftertouch dropped')
  }
  for (const queue of active.values())
    for (const { note, source } of queue) {
      note.end = (file.ends[source]! * 48) / file.ppq
      add(
        { at: (note.start * file.ppq) / 48, track: source },
        'approximated',
        `note ${note.pitch} has no off; ended at the source track end`,
      )
    }
  const metas = (type: number) => file.events.filter((e) => e.meta === type)
  const tempos = metas(0x51).flatMap((event) => {
    const us = valueOf(event.data)
    if (!us) {
      add(event, 'dropped', 'zero MIDI tempo is invalid')
      return []
    }
    const raw = 60_000_000 / us
    const bpm = Math.max(BPM_RANGE.min, Math.min(BPM_RANGE.max, raw))
    if (bpm !== raw) add(event, 'approximated', `tempo ${raw} BPM clamped to ${bpm} BPM`)
    return [{ event, at: (event.at * 48) / file.ppq, bpm }]
  })
  const meters = metas(0x58).flatMap((event) => {
    const denominator = 2 ** event.data[1]!,
      numerator = event.data[0]!
    if (!numerator) {
      add(event, 'dropped', 'zero time-signature numerator is invalid')
      return []
    }
    let sig: TimeSig = [numerator, denominator]
    if (![2, 4, 8].includes(denominator) || numerator > 16) {
      const exact = [8, 4, 2]
        .map((d): TimeSig => [(numerator * d) / denominator, d])
        .find(([n]) => Number.isInteger(n) && n >= 1 && n <= 16)
      sig = exact ?? [Math.max(1, Math.min(16, Math.round((numerator * 8) / denominator))), 8]
      add(
        event,
        'approximated',
        `time signature ${numerator}/${denominator} (denominator ${denominator}) represented as ${sig[0]}/${sig[1]}`,
      )
    }
    const raw = (event.at * 48) / file.ppq,
      at = Math.round(raw / 12) * 12
    if (Math.abs(at - raw) > 1e-8)
      add(event, 'approximated', 'time-signature boundary moved to the nearest 16th')
    return [{ event, at, sig }]
  })
  const initialMeter = meters.filter((m) => m.at === 0).at(-1)
  const doc: MusicDoc = {
    format: 'gladmusic',
    schema: 2,
    // without the characters XML cannot hold, so the saved song reopens
    meta: {
      title: writableText(options.title ?? file.names.find(Boolean) ?? '').trim() || 'Untitled',
    },
    global: { bpm: tempos[0]?.bpm ?? 120, timeSig: initialMeter?.sig ?? [4, 4], key: 'C major' },
    seed: 1,
    sections: [{ id: 'score', name: 'Score', bars: [] }],
    form: ['score'],
    tracks: [],
    master: defaultMaster(),
  }
  if (doc.meta.title.length > 200) {
    doc.meta.title = cutText(doc.meta.title, 200)
    report.push({
      kind: 'approximated',
      what: 'title shortened to the score format limit of 200 characters',
    })
  }
  if (tempos[0] && tempos[0].at > 0)
    add(tempos[0].event, 'approximated', 'first tempo applied from the score start')
  // A meter event gives an explicit boundary; initial silence by itself does not.
  const end = Math.max(0, ...file.ends.map((t) => (t * 48) / file.ppq))
  const bars: MidiBar[] = []
  let start = 0,
    sig = doc.global.timeSig,
    meterIndex = meters.findIndex((m) => m.at > 0)
  if (meterIndex < 0) meterIndex = meters.length
  while (start < end - 1e-8 || !bars.length) {
    let changed = false
    while (meters[meterIndex] && meters[meterIndex]!.at <= start) {
      sig = meters[meterIndex]!.sig
      changed = true
      meterIndex++
    }
    const full = barTicks(sig),
      next = meters[meterIndex]
    const ticks = next && next.at < start + full ? next.at - start : full
    const bar: MidiBar['bar'] = {
      notes: {},
      ...(changed ? { timeSig: [...sig] as TimeSig } : {}),
      ...(ticks < full ? { partial: ticks } : {}),
    }
    bars.push({ start, ticks, timeSig: sig, bar })
    if (ticks < full)
      add(next!.event, 'approximated', 'time signature change mid-bar shortened the preceding bar')
    start += ticks
    if (bars.length > 4096)
      throw new Error('MIDI exceeds 4096 measures in one section; split the file before importing.')
  }
  doc.sections[0]!.bars = bars.map((b) => b.bar)
  const setMeta = (
    event: MidiEvent,
    at: number,
    field: 'tempo' | 'key',
    value: number | string,
  ) => {
    const index = midiBarAt(bars, at),
      bar = bars[index]!
    // a tempo inside a bar stays at its tick (schema 3 `tempoAt`)
    const tick = Math.round(at - bar.start)
    if (field === 'tempo' && tick > 0 && tick < bar.ticks) {
      const list = (bar.bar.tempoAt ??= [])
      // two tempos at one tick: the first lasts no time, so only the last is kept
      const same = list.find((t) => t.at === tick)
      if (same) same.bpm = value as number
      else list.push({ at: tick, bpm: value as number })
      return
    }
    if (Math.abs(at - bar.start) > 1e-8)
      add(
        event,
        'approximated',
        `${field === 'tempo' ? 'tempo' : 'key'} change mid-bar moved to the bar start`,
      )
    if (field === 'key' && bar.bar.key !== undefined)
      add(event, 'approximated', 'multiple key changes in one bar; last change used')
    if (field === 'tempo') bar.bar.tempo = value as number
    else bar.bar.key = value as string
  }
  for (const { event, at, bpm } of tempos.slice(1)) {
    const tick = Math.round(at)
    if (Math.abs(tick - at) > 1e-8)
      add(event, 'approximated', 'mid-bar tempo rounded to a whole tick')
    if (tick < start) setMeta(event, tick, 'tempo', bpm)
  }
  for (const event of metas(0x59)) {
    const key = keyOf(event.data),
      at = (event.at * 48) / file.ppq
    if (!key) add(event, 'dropped', 'unsupported key signature')
    else if (at === 0) doc.global.key = key
    else setMeta(event, at, 'key', key)
  }
  const makeTrack = (id: string, name: string, preset: InstrumentPreset): Track => {
    if (name.length > 80)
      report.push({
        kind: 'approximated',
        part: name,
        what: 'track name shortened to the score format limit of 80 characters',
      })
    return {
      id,
      name: cutText(name, 80),
      kind: 'notes',
      instrument: { preset, params: defaultParams(preset) },
      mix: defaultMix(),
    }
  }
  // a track for each instrument of a channel, unless a score cannot hold that many
  const tracksOf = ({ channel, notes }: Part) =>
    channel === 9
      ? new Set(notes.map((note) => presetForProgram(note.pitch, 9)).filter(drumKeyForPreset)).size
      : byInstrument(notes).length
  const splits = [...parts.values()].reduce((sum, part) => sum + tracksOf(part), 0) <= MAX_TRACKS
  for (const part of [...parts.values()].sort(
    (a, b) => a.source - b.source || a.channel - b.channel,
  )) {
    const label = sourceName(part.source)
    const id = `midi-${part.source + 1}-${part.channel + 1}`
    if (part.channel === 9) {
      const supported = new Map<InstrumentPreset, MidiNote[]>()
      for (const note of part.notes) {
        const preset = presetForProgram(note.pitch, 9)
        if (!drumKeyForPreset(preset)) {
          const flag = `${part.source}:drum:${note.pitch}`
          if (!once.has(flag)) {
            once.add(flag)
            report.push({
              kind: 'dropped',
              part: label,
              measure: midiBarAt(bars, note.start) + 1,
              what: `unsupported drum note ${note.pitch}`,
            })
          }
          continue
        }
        const hits = supported.get(preset) ?? []
        hits.push(note)
        supported.set(preset, hits)
      }
      for (const preset of DRUM_PRESETS) {
        const hits = supported.get(preset)
        if (!hits) continue
        const track = makeTrack(
          `${id}-${preset}`,
          `${file.names[part.source] ? `${file.names[part.source]} — ` : ''}${preset[0]!.toUpperCase()}${preset.slice(1)}`,
          preset,
        )
        track.kind = 'auto'
        track.role = 'drums'
        track.pattern = {
          role: 'drums',
          steps: Array<number>(barTicks(doc.global.timeSig) / 12).fill(0),
        }
        doc.tracks.push(track)
        for (const bar of bars) {
          bar.bar.patterns ??= {}
          bar.bar.patterns[track.id] = {
            role: 'drums',
            steps: Array<number>(barTicks(bar.timeSig) / 12).fill(0),
          }
        }
        for (const hit of hits) {
          const originalBar = bars[midiBarAt(bars, hit.start)]!
          let at = originalBar.start + Math.round((hit.start - originalBar.start) / 12) * 12
          const last = bars.at(-1)!
          at = Math.min(at, last.start + last.ticks - 12)
          const b = midiBarAt(bars, at),
            bar = bars[b]!,
            step = Math.round((at - bar.start) / 12)
          const pattern = bar.bar.patterns![track.id]!
          if (pattern.role !== 'drums') continue
          if (Math.abs(at - hit.start) > 1e-8)
            report.push({
              kind: 'approximated',
              part: label,
              measure: b + 1,
              what: `drum onset moved by ${Number(Math.abs(at - hit.start).toFixed(3))} ticks`,
            })
          if (pattern.steps[step])
            report.push({
              kind: 'approximated',
              part: label,
              measure: b + 1,
              what: `duplicate ${preset} hits in one step merged at the highest velocity`,
            })
          pattern.steps[step] = Math.max(pattern.steps[step]!, hit.vel)
        }
        report.push({
          kind: 'approximated',
          part: label,
          what: `${preset} drum lengths and kit variants represented by fixed 16th-step hits`,
        })
      }
      if (pedals.get(9)?.length)
        report.push({ kind: 'dropped', part: label, what: 'sustain pedal on drum auto patterns' })
      continue
    }
    const marks = pedals.get(part.channel) ?? []
    const groups = splits ? byInstrument(part.notes) : [part.notes]
    groups.forEach((group, n) => {
      const { program } = group[0]!
      const preset = presetForProgram(program, part.channel)
      const own = file.names[part.source]
      const instrument = GM_NAMES[program]!
      const track = makeTrack(
        n ? `${id}-${preset}` : id,
        own ? (n ? `${own} — ${instrument}` : own) : instrument,
        preset,
      )
      doc.tracks.push(track)
      if (group.some((note) => note.program !== program))
        report.push({
          kind: 'dropped',
          part: label,
          what: 'program changes after the first note; first program retained',
        })
      report.push({
        kind: 'approximated',
        part: label,
        what: `GM ${instrument} mapped to ${preset}`,
      })
      const notes = notateMidi(group, bars, label, report)
      attachPedal(groups.length > 1 ? pedalUnder(marks, group) : marks, notes, bars, label, report)
      bars.forEach((bar, i) => {
        bar.bar.notes[track.id] = notes[i]!
      })
    })
  }
  if (!doc.tracks.length) {
    const track = makeTrack('midi-silence', file.names.find(Boolean) || 'Silence', 'epiano')
    doc.tracks.push(track)
    notateMidi([], bars, track.name, report).forEach((notes, i) => {
      bars[i]!.bar.notes[track.id] = notes
    })
  }
  if (doc.tracks.length > MAX_TRACKS)
    throw new Error(
      'MIDI exceeds the score format limit of 64 tracks; split the file before importing.',
    )
  for (const item of pending) report.push({ ...item.note, measure: midiBarAt(bars, item.at) + 1 })
  const broken = checkScore(doc).find(
    (issue) => issue.code === 'bar-underfull' || issue.code === 'bar-overfull',
  )
  if (broken)
    throw new Error(
      `MIDI could not be notated in ${broken.track}, measure ${broken.bar}: ${broken.message}`,
    )
  // MIDI has pitches without names (format-ops.md, Respelling)
  const named = doc.tracks.filter((t) => !DRUM_PRESETS.includes(t.instrument.preset))
  for (const section of doc.sections)
    respell(
      doc,
      section,
      named.map((t) => t.id),
    )
  // the mix only, one unit per source track and channel (Default import mix)
  const units = new Map<string, MixUnit>()
  for (const track of doc.tracks) {
    const key = /^midi-\d+-\d+/.exec(track.id)?.[0] ?? track.id
    const unit = units.get(key)
    if (unit) unit.tracks.push(track)
    else units.set(key, { name: track.name, tracks: [track] })
  }
  const mix = options.defaultMix === false ? [] : applyImportMix([...units.values()])
  return { doc, report, mix }
}

/** A score as a type 1 Standard MIDI File, auto tracks written out as notes. */
export function exportMidi(doc: MusicDoc): { bytes: Uint8Array; report: InterchangeNote[] } {
  const arr = arrange(doc)
  const report: InterchangeNote[] = []
  const drums = (track: Track) =>
    track.role === 'drums' || drumKeyForPreset(track.instrument.preset) !== undefined
  if (doc.tracks.filter((t) => !drums(t)).length > 15)
    throw new Error(
      'MIDI supports at most 15 melodic tracks with distinct channels; merge tracks before exporting.',
    )
  const rounded = new Set<string>()
  const tick = (beat: number, part?: string) => {
    const raw = beat * 480,
      value = Math.round(raw)
    if (Math.abs(raw - value) > 1e-7 && !rounded.has(part ?? 'tempo')) {
      rounded.add(part ?? 'tempo')
      report.push({
        kind: 'approximated',
        ...(part ? { part } : {}),
        what: 'fractional MIDI tick rounded at PPQ 480',
      })
    }
    return value
  }
  const conductor: WireEvent[] = [{ at: 0, order: 0, data: midiMeta(3, midiText(doc.meta.title)) }]
  for (const segment of arr.tempo) {
    const raw = segment.spb * 1e6,
      value = Math.max(1, Math.min(0xffffff, Math.round(raw)))
    if (Math.abs(raw - value) > 1e-7 && !rounded.has('tempo-value')) {
      rounded.add('tempo-value')
      report.push({
        kind: 'approximated',
        what: 'tempo rounded or clamped to MIDI microseconds per quarter note',
      })
    }
    conductor.push({ at: tick(segment.beat), order: 1, data: midiMeta(0x51, uintBytes(value, 3)) })
  }
  let timeSig = '',
    previousKey = '',
    previousPartial = false
  for (const [i, bar] of arr.bars.entries()) {
    const signature = bar.timeSig.join('/')
    if (signature !== timeSig || previousPartial) {
      timeSig = signature
      conductor.push({
        at: tick(bar.start),
        order: 2,
        data: midiMeta(0x58, [bar.timeSig[0], Math.log2(bar.timeSig[1]), 24, 8]),
      })
    }
    previousPartial = Math.abs(bar.beats * 48 - barTicks(bar.timeSig)) > 1e-8
    if (bar.key !== previousKey) {
      previousKey = bar.key
      const data = keyBytes(bar.key)
      if (data) conductor.push({ at: tick(bar.start), order: 3, data: midiMeta(0x59, data) })
      else
        report.push({
          kind: 'dropped',
          measure: i + 1,
          what: `key signature ${bar.key} cannot be represented in MIDI`,
        })
    }
  }
  if (previousPartial) {
    const last = arr.bars.at(-1)!
    conductor.push({
      at: tick(arr.totalBeats),
      order: 2,
      data: midiMeta(0x58, [last.timeSig[0], Math.log2(last.timeSig[1]), 24, 8]),
    })
  }
  report.push({
    kind: 'dropped',
    what: 'master effects, output gain and render seed are not represented in MIDI',
  })
  report.push(...lostCurves(doc), ...lostClefs(doc), ...lostTabs(doc))
  // the title only (interchange.md, Song metadata)
  if (Object.keys(doc.meta).some((field) => field !== 'title'))
    report.push({
      kind: 'dropped',
      what: 'song metadata other than the title is not represented in this MIDI export',
    })
  for (const track of doc.tracks)
    if (
      doc.sections.some((section) =>
        section.bars.some((bar) => (bar.notes[track.id] ?? []).some((e) => e.lyric?.length)),
      )
    )
      report.push({
        kind: 'dropped',
        part: track.name,
        what: 'lyrics are not written to this MIDI export (MusicXML and ABC keep them)',
      })
  for (const section of doc.sections)
    section.bars.forEach((bar, i) => {
      if (bar.chords?.length)
        report.push({
          kind: 'dropped',
          part: section.name,
          measure: i + 1,
          what: 'chord symbols dropped',
        })
      if (
        bar.repeatStart ||
        bar.repeatEnd ||
        bar.ending ||
        bar.segno ||
        bar.jump ||
        bar.fine ||
        bar.toCoda ||
        bar.coda
      )
        report.push({
          kind: 'approximated',
          part: section.name,
          measure: i + 1,
          what: 'repeats and navigation written out in performance order',
        })
      for (const [id, notes] of Object.entries(bar.notes)) {
        const notation = new Set<string>()
        for (const note of notes) {
          if (note.tie) notation.add('ties')
          if (note.tuplet) notation.add('tuplets')
          if (note.voice) notation.add('voices')
          if (note.grace) notation.add('grace notes')
          if (note.dyn || note.hairpin) notation.add('dynamics and hairpins')
          if (note.art?.length) notation.add('articulations')
          if (note.slur) notation.add('slurs')
          if (note.orn || note.trem) notation.add('ornaments and tremolos')
          if (note.tech) notation.add('pizzicato and arco')
          if (note.words || note.rehearsal || note.ottava || note.hairpinText)
            notation.add('expression text, rehearsal marks and octave lines')
        }
        if (notation.size)
          report.push({
            kind: 'approximated',
            part: doc.tracks.find((t) => t.id === id)!.name,
            measure: i + 1,
            what: `${[...notation].join(', ')} written out as performed notes and tempo events`,
          })
      }
    })
  const tracks = [conductor]
  let melodicChannel = 0
  for (const { track, events } of arr.tracks) {
    const isDrum = drums(track)
    if (melodicChannel === 9) melodicChannel++
    const channel = isDrum ? 9 : melodicChannel++
    const wire: WireEvent[] = [
      { at: 0, order: 0, data: midiMeta(3, midiText(track.name)) },
      { at: 0, order: 1, data: [0xc0 | channel, programForPreset(track.instrument.preset)] },
    ]
    if (track.kind === 'auto')
      report.push({
        kind: 'approximated',
        part: track.name,
        what: 'auto track pattern written out as notes; pattern provenance is lost',
      })
    report.push({
      kind: 'approximated',
      part: track.name,
      what: 'instrument timbre and synthesis parameters replaced by a General MIDI program',
    })
    if (Object.values(track.mix).some((v) => (typeof v === 'number' ? v !== 0 : v)))
      report.push({
        kind: 'dropped',
        part: track.name,
        what: 'track mix settings (gain, pan, reverb, mute and solo)',
      })
    const program = programForPreset(track.instrument.preset)
    let pizzicato = false
    for (const event of events) {
      // the written length: the pedal's hold goes out as CC64 below, not as a longer note
      const start = tick(event.start, track.name),
        end = Math.max(start + 1, tick(event.start + event.dur - (event.held ?? 0), track.name))
      // pizzicato plays as GM Pizzicato Strings (docs/spec/music.md, MIDI)
      if (!isDrum && !!event.pizz !== pizzicato) {
        pizzicato = !!event.pizz
        wire.push({ at: start, order: 3, data: [0xc0 | channel, pizzicato ? PIZZICATO : program] })
      }
      const vel = Math.max(1, Math.min(127, Math.round(event.vel * 127)))
      for (const pitch of event.pitches) {
        const key = isDrum ? (drumKeyForPreset(track.instrument.preset) ?? pitch) : pitch
        wire.push(
          { at: start, order: 4, data: [0x90 | channel, key, vel] },
          { at: end, order: 2, data: [0x80 | channel, key, 0] },
        )
      }
    }
    let pedalDown = false
    if (track.kind === 'notes') {
      const marks = arr.bars
        .flatMap((bar) => {
          const notes = bar.section.bars[bar.bar - 1]!.notes[track.id] ?? []
          return voicesIn(notes).flatMap((voice) =>
            timeVoice(voiceEvents(notes, voice)).flatMap((t) => [
              ...(t.event.pedal ? [{ beat: bar.start + t.start / 48, pedal: t.event.pedal }] : []),
              ...(t.event.pedalAt ?? []).map((p) => ({
                beat: bar.start + (t.start + p.at) / 48,
                pedal: p.pedal,
              })),
            ]),
          )
        })
        .sort((a, b) => a.beat - b.beat)
      for (const mark of marks) {
        if (mark.pedal !== 'down')
          wire.push({ at: tick(mark.beat, track.name), order: 3, data: [0xb0 | channel, 64, 0] })
        if (mark.pedal !== 'up')
          wire.push({ at: tick(mark.beat, track.name), order: 3, data: [0xb0 | channel, 64, 127] })
        pedalDown = mark.pedal !== 'up'
      }
      if (pedalDown)
        wire.push({ at: tick(arr.totalBeats, track.name), order: 3, data: [0xb0 | channel, 64, 0] })
    }
    tracks.push(wire)
  }
  return { bytes: writeMidi(tracks, tick(arr.totalBeats)), report }
}
