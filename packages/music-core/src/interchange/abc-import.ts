// SPDX-License-Identifier: Apache-2.0
/**
 * ABC 2.1 import (docs/spec/music.md, Interchange › ABC): the reader's voices of bars
 * become notes tracks of one score; every place it could not keep exactly is reported.
 */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  barTicks,
  defaultMaster,
  defaultMix,
  defaultParams,
  durationFor,
  DURATION_BASES,
  type Bar,
  type InstrumentPreset,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type TimeSig,
  type Track,
} from '../model'
import { setBarClef } from '../clefs'
import { trackClef } from '../tracks'
import { declareLyricVersions } from '../lyric-versions'
import { MAX_EVENTS, MAX_TUPLET, parseMusicFile, serialize } from '../file'
import { importedName, importedTitle } from '../file-meta'
import { percussionPreset, presetForProgram } from './gm'
import { applyImportMix } from './import-mix'
import { METADATA_LIMITS, splitNames } from '@gladoffice/gladformat/metadata'
import { fragments } from './musicxml-written'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { readTune, splitTunes, type Item, type Tune, type Voice, type VoiceBar } from './abc-read'

export interface AbcImportOptions extends ImportOptions {
  /** the X: number of the tune to import; the first tune when omitted */
  tune?: number
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
const onGrid = (ticks: number) => close(ticks, Math.round(ticks / 3) * 3)

/** The tunes of an ABC file: their X: numbers and titles, in order. */
export function abcTunes(text: string): { x?: number; title: string }[] {
  return splitTunes(text).tunes.map((lines) => ({
    ...(/^X:\s*(\d+)/.exec(lines[0]!) ? { x: Number(/^X:\s*(\d+)/.exec(lines[0]!)![1]) } : {}),
    title: (lines.find((l) => /^T:/.test(l)) ?? 'T:').slice(2).trim(),
  }))
}

export function importAbcText(text: string, options: AbcImportOptions = {}): ImportResult {
  const { header, tunes } = splitTunes(text)
  const report: InterchangeNote[] = []
  const seen = new Set<string>()
  const voiceNames = new Map<Voice, string>()
  const barNumbers = new Map<Voice, number>()
  const push = (note: InterchangeNote) => {
    const key = JSON.stringify(note)
    if (seen.has(key)) return
    seen.add(key)
    report.push(note)
  }
  let lines: string[]
  if (!tunes.length) {
    // a fragment without X: is read as one tune
    if (!header.some((l) => /^K:/.test(l)))
      throw new Error('ABC: no tune found (no X: or K: field)')
    lines = ['X:1', ...header]
  } else if (options.tune !== undefined) {
    const found = tunes.find((t) => new RegExp(`^X:\\s*${options.tune}\\b`).test(t[0]!))
    if (!found) throw new Error(`ABC: no tune X:${options.tune} in the file`)
    lines = found
  } else lines = tunes[0]!
  if (tunes.length > 1)
    push({
      kind: 'dropped',
      what: `${tunes.length - 1} more tune${tunes.length > 2 ? 's' : ''} in the file (one tune is imported)`,
    })
  const tune = readTune(tunes.length ? header : [], lines, (kind, what, voice) =>
    push({
      kind,
      ...(voice ? { part: voiceNames.get(voice) ?? voice.name ?? voice.id } : {}),
      ...(voice ? { measure: (barNumbers.get(voice) ?? voice.bars.length) + 1 } : {}),
      what,
    }),
  )
  const { doc, mix } = assemble(tune, options, push, voiceNames, barNumbers)
  return { doc, report, mix }
}

function assemble(
  tune: Tune,
  options: AbcImportOptions,
  push: (note: InterchangeNote) => void,
  voiceNames: Map<Voice, string>,
  barNumbers: Map<Voice, number>,
): Pick<ImportResult, 'doc' | 'mix'> {
  const voices = tune.voices.filter((v) => v.bars.length)
  if (!voices.length) throw new Error('ABC: the tune has no notes')
  const title = importedTitle(importedTitle(tune.title, '') || options.title, 'Score')
  const timeSig: TimeSig = tune.meter ?? voices[0]!.bars[0]!.meter ?? [4, 4]
  const key = tune.key.key
  const bpm = tune.bpm ?? 120
  // tracks: one per voice, ids from the voice ids
  const used = new Set<string>()
  const tracks: Track[] = voices.map((v, vi) => {
    let id = v.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || `voice${vi + 1}`
    if (v.id === 'default') id = 'melody'
    for (let n = vi + 1; used.has(id); n++) id = `${id.slice(0, 36)}-${n}`
    used.add(id)
    const name = cutText(
      v.name ?? (v.id === 'default' ? 'Melody' : voices.length === 1 ? v.id : `Voice ${v.id}`),
      80,
    )
    voiceNames.set(v, name)
    let preset: InstrumentPreset
    if (v.percussion) {
      const keys = new Set(
        v.bars.flatMap((b) =>
          b.layers.flat().flatMap((i) => (i.event.pitch === null ? [] : [i.event.pitch])),
        ),
      )
      preset = percussionPreset([...keys][0]) ?? 'woodblock'
      if (keys.size > 1)
        push({
          kind: 'approximated',
          part: name,
          what: 'percussion voice played with one drum sound',
        })
    } else preset = presetForProgram(v.program ?? 0, 0)
    return {
      id,
      name,
      kind: 'notes',
      instrument: { preset, params: defaultParams(preset) },
      mix: defaultMix(),
      ...(v.clef && !v.percussion ? { clef: v.clef } : {}),
    }
  })
  // sections: the implicit one (before any P:) and each part, with bars
  const sectionIds = new Set<string>()
  const sections: (Section & { label: string })[] = []
  const indexOf = new Map<number, number>()
  tune.sections.forEach((s, si) => {
    if (!voices.some((v) => v.bars.some((b) => b.section === si))) return
    let id =
      si === 0
        ? 'score'
        : s.label
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '')
            .slice(0, 40) || `part${si}`
    for (let n = si; sectionIds.has(id); n++) id = `${id.slice(0, 36)}-${n}`
    sectionIds.add(id)
    indexOf.set(si, sections.length)
    sections.push({
      id,
      name: cutText(s.name ?? (si === 0 ? title : s.label), 80),
      bars: [],
      label: s.label,
    })
  })
  let form: string[]
  if (tune.order?.length) {
    form = []
    if (indexOf.has(0)) form.push('score')
    for (const label of tune.order) {
      const section = sections.find((s, i) =>
        i > 0 || !indexOf.has(0) ? s.label === label : false,
      )
      if (section) form.push(section.id)
      else push({ kind: 'dropped', what: `part ${label} in the play order (P:) has no music` })
    }
    if (indexOf.has(0) && sections.length > 1)
      push({ kind: 'approximated', what: 'music before the first part played once at the start' })
    for (const s of sections)
      if (!form.includes(s.id))
        push({ kind: 'dropped', what: `part ${s.label} is not in the play order (P:)` })
    if (!form.length) form = sections.map((s) => s.id)
  } else form = sections.map((s) => s.id)

  let running = bpm
  /** the clef each voice is read in, treble when it names none */
  const shown = voices.map((v) => v.clef ?? 'treble')
  for (const [si, index] of indexOf) {
    const section = sections[index]!
    const perVoice = voices.map((v) => v.bars.filter((b) => b.section === si))
    const count = Math.max(...perVoice.map((b) => b.length))
    let prevKey = key
    let prevMeter: TimeSig = timeSig
    let prevTempo = bpm
    for (let b = 0; b < count; b++) {
      const bar: Bar = { notes: {} }
      const sources = perVoice.map((list) => list[b])
      const lead = sources.find(Boolean)!
      // key, meter and tempo: from the first voice that has the bar
      const meter = lead.meter
      const ticksOf = (vb: VoiceBar | undefined, overlay: number) =>
        vb && !vb.measureRest ? timeLayer(vb.layers[overlay] ?? []).ticks : 0
      const nominal = barTicks(meter ?? prevMeter)
      let length = Math.max(
        ...sources.flatMap((vb) => (vb ? vb.layers.map((_, l) => ticksOf(vb, l)) : [0])),
      )
      if (
        sources.every(
          (vb) => !vb || vb.measureRest || !vb.layers.some((l) => l.length && ticksOf(vb, 0) > 0),
        )
      )
        length = Math.max(length, nominal)
      if (sources.some((vb) => vb?.measureRest)) length = Math.max(length, nominal)
      length = Math.max(3, Math.round(length / 3) * 3)
      if (lead.key !== prevKey) bar.key = lead.key
      if (meter && JSON.stringify(meter) !== JSON.stringify(prevMeter)) bar.timeSig = meter
      prevKey = lead.key
      if (meter) prevMeter = meter
      if (length !== barTicks(prevMeter)) {
        if (length > 16 * 192) throw new Error('ABC: a bar is longer than 16 whole notes')
        bar.partial = length
        if (meter && length > barTicks(prevMeter))
          push({
            kind: 'approximated',
            part: voiceNames.get(voices[sources.indexOf(lead)]!),
            measure: b + 1,
            what: 'overfull measure lengthened to its notes',
          })
      }
      // bar fields: the first voice's; a different value in another voice is reported
      sources.forEach((vb, vi) => {
        if (!vb) return
        for (const [field, value] of Object.entries(vb.fields) as [keyof Bar, unknown][]) {
          if (field === 'tempo') continue
          if (bar[field] === undefined)
            (bar as unknown as Record<string, unknown>)[field] = structuredClone(value)
          else if (JSON.stringify(bar[field]) !== JSON.stringify(value))
            push({
              kind: 'approximated',
              part: voiceNames.get(voices[vi]!),
              measure: b + 1,
              what: `voices disagree on ${field}; the first voice’s is kept`,
            })
        }
      })
      if (lead.fields.tempo !== undefined && lead.fields.tempo !== prevTempo)
        bar.tempo = lead.fields.tempo
      // ABC's tempo runs on across parts; each of our sections starts from the global one
      if (b === 0 && lead.fields.tempo === undefined && running !== bpm) bar.tempo = running
      if (lead.fields.tempo !== undefined) prevTempo = running = lead.fields.tempo
      const chords = new Map<number, string>()
      const tempoAt: { at: number; bpm: number }[] = []
      voices.forEach((v, vi) => {
        const vb = sources[vi]
        barNumbers.set(v, b)
        const reportHere = (kind: 'dropped' | 'approximated', what: string) =>
          push({ kind, part: voiceNames.get(v), measure: b + 1, what })
        const events: NoteEvent[] = []
        const layers = vb?.layers ?? []
        let voiceNo = 0
        layers.forEach((layer, li) => {
          // an overlay of spacers only carries chord symbols: it is not a voice
          const kept = li === 0 || layer.some((i) => i.tempo === undefined && !i.invisible)
          const timed = timeLayer(layer)
          // chord symbols and tempo marks of every layer, at their times
          for (const t of timed.items) {
            for (const symbol of t.item.chords ?? [])
              placeChord(chords, symbol, t.start, prevMeter, length, reportHere)
            if (t.item.tempo !== undefined) {
              const at = Math.round(t.start)
              if (at <= 0) bar.tempo = t.item.tempo
              else if (at < length) tempoAt.push({ at, bpm: t.item.tempo })
              prevTempo = t.item.tempo
              if (vi === sources.indexOf(lead)) running = t.item.tempo
            }
          }
          if (!kept) return
          voiceNo++
          if (voiceNo > 8) {
            reportHere('dropped', 'a ninth overlay voice')
            return
          }
          const out = layerEvents(vb!, layer, length, reportHere)
          for (const e of out) events.push(voiceNo > 1 ? { ...e, voice: voiceNo as 2 } : e)
        })
        if (!vb) {
          events.push(...fragments({ pitch: null, dur: { base: 4 } }, length))
          reportHere('approximated', 'underfull voice padded with rests')
        }
        if (events.length > MAX_EVENTS)
          throw new Error(
            `ABC: bar ${b + 1} has more than ${MAX_EVENTS} events in one voice; split the tune`,
          )
        bar.notes[tracks[vi]!.id] = events
        if (vb?.clef && vb.clef !== shown[vi] && !v.percussion) {
          setBarClef(bar, tracks[vi]!.id, (shown[vi] = vb.clef))
          // the voice changes from ABC's default, not from a clef chosen from the notes
          tracks[vi]!.clef ??= 'treble'
        }
      })
      if (chords.size)
        bar.chords = [...chords]
          .sort((a, b) => a[0] - b[0])
          .map(([beat, symbol]) => ({ beat, symbol }))
      if (tempoAt.length)
        bar.tempoAt = tempoAt
          .sort((a, b) => a.at - b.at)
          .filter((t, i, all) => i === all.length - 1 || all[i + 1]!.at !== t.at)
      section.bars.push(bar)
    }
  }
  const doc: MusicDoc = {
    format: 'gladmusic',
    schema: 2,
    // every C: name a composer (interchange.md, Song metadata)
    meta: {
      title,
      ...(tune.composer
        ? {
            authors: splitNames(tune.composer)
              .map(importedName)
              .filter(Boolean)
              .slice(0, METADATA_LIMITS.items)
              .map((name) => ({ name, role: 'composer' })),
          }
        : {}),
    },
    global: { bpm, key, timeSig },
    seed: 1,
    sections: sections.map(({ label: _label, ...s }) => s),
    form,
    tracks,
    master: defaultMaster(),
  }
  const mix =
    options.defaultMix === false
      ? []
      : applyImportMix(tracks.map((t) => ({ name: t.name, tracks: [t] })))
  // validate against the native schema and choose its canonical schema version
  // a voice's clef is kept where the clef chosen from the notes would differ (Tracks › Clef)
  for (const track of doc.tracks) {
    const clef = track.clef
    delete track.clef
    if (clef && trackClef(doc, track.id) !== clef) track.clef = clef
  }
  declareLyricVersions(doc, tune.lyrics)
  return { doc: parseMusicFile(serialize(doc)), mix }
}

interface TimedItem {
  item: Item
  start: number
  /** sounding ticks */
  ticks: number
}
/** Items of a layer with their times: tuplet members scaled by q/p, graces and marks 0. */
function timeLayer(layer: Item[]): { items: TimedItem[]; ticks: number } {
  let at = 0
  const items: TimedItem[] = []
  for (const item of layer) {
    const ticks =
      item.grace || item.tempo !== undefined
        ? 0
        : item.group
          ? (item.written * item.group.q) / item.group.p
          : item.written
    items.push({ item, start: at, ticks })
    at += ticks
  }
  return { items, ticks: at }
}

function placeChord(
  chords: Map<number, string>,
  symbol: string,
  start: number,
  meter: TimeSig,
  length: number,
  report: (kind: 'dropped' | 'approximated', what: string) => void,
) {
  const beatTicks = 192 / meter[1]
  const exact = start / beatTicks
  let beat = Math.round(exact) + 1
  const beats = Math.max(1, Math.ceil(length / beatTicks - 1e-6))
  if (!close(exact, Math.round(exact)))
    report('approximated', `chord symbol ${symbol} moved to the nearest whole beat`)
  beat = Math.max(1, Math.min(beat, beats, meter[0], 32))
  const existing = chords.get(beat)
  if (existing === undefined) chords.set(beat, symbol)
  else if (existing !== symbol)
    report('dropped', `chord symbol ${symbol} at a beat that has ${existing}`)
}

/** A layer's events, exactly filling `length` ticks (docs/spec/music.md, Bar integrity). */
function layerEvents(
  vb: VoiceBar,
  layer: Item[],
  length: number,
  report: (kind: 'dropped' | 'approximated', what: string) => void,
): NoteEvent[] {
  const out: NoteEvent[] = []
  let at = 0
  const items = layer.filter((i) => i.tempo === undefined)
  if (vb.measureRest) {
    const rest = items.find((i) => !i.grace)
    return fragments({ ...(rest?.event ?? { pitch: null, dur: { base: 1 } }), pitch: null }, length)
  }
  const add = (event: NoteEvent, ticks: number) => {
    let t = ticks
    if (!onGrid(t) || t < 3) {
      report('approximated', 'note length rounded to notation grid')
      t = Math.max(3, Math.round(t / 3) * 3)
    }
    if (at + t > length + 1e-6) {
      t = length - at
      report('dropped', 'notes past the bar’s length cut')
      if (t < 3) return
    }
    out.push(...fragments(event, t))
    at += t
  }
  for (let i = 0; i < items.length;) {
    const item = items[i]!
    if (item.grace) {
      out.push(graceEvent(item, report))
      i++
      continue
    }
    if (item.group) {
      const group = item.group
      const members: Item[] = []
      let j = i
      while (j < items.length && (items[j]!.grace || items[j]!.group === group))
        members.push(items[j++]!)
      while (members.length && members.at(-1)!.grace) {
        members.pop()
        j--
      }
      const written = members.filter((m) => !m.grace).reduce((s, m) => s + m.written, 0)
      const complete = members.filter((m) => !m.grace).length === group.members.length
      const tuplet = complete ? tupletFor(written, group.p, group.q) : undefined
      const actual = (written * group.q) / group.p
      if (
        tuplet &&
        members.every((m) => m.grace || onGrid(m.written)) &&
        at + actual <= length + 1e-6
      ) {
        let first = true
        for (const m of members) {
          if (m.grace) {
            out.push(graceEvent(m, report))
            continue
          }
          const parts = fragments(m.event, Math.round(m.written))
          if (first) parts[0] = { ...parts[0]!, tuplet }
          first = false
          out.push(...parts)
        }
        at += Math.round(actual)
      } else {
        report('approximated', 'unsupported or incomplete tuplet flattened to notation grid')
        for (const m of members)
          if (m.grace) out.push(graceEvent(m, report))
          else add(m.event, (m.written * group.q) / group.p)
      }
      i = j
      continue
    }
    if (item.invisible) {
      // a spacer: a rest that shows nothing
      add({ ...item.event }, item.written)
    } else add(item.event, item.written)
    i++
  }
  if (at < length - 1e-6) {
    out.push(...fragments({ pitch: null, dur: { base: 4 } }, length - at))
    if (items.length) report('approximated', 'underfull voice padded with rests')
  }
  return out
}

/** n:m:unit for a group of `written` ticks played as p notes in the time of q. */
function tupletFor(written: number, p: number, q: number): NoteEvent['tuplet'] {
  if (p === q) return undefined
  for (const unit of DURATION_BASES) {
    const k = (written * unit) / 192
    if (!close(k, Math.round(k))) continue
    const n = Math.round(k)
    const m = (n * q) / p
    if (!close(m, Math.round(m))) continue
    if (n >= 2 && n <= MAX_TUPLET && m >= 1 && Math.round(m) <= MAX_TUPLET && n !== Math.round(m))
      return { n, m: Math.round(m), unit }
  }
  return undefined
}

function graceEvent(
  item: Item,
  report: (kind: 'dropped' | 'approximated', what: string) => void,
): NoteEvent {
  let dur = durationFor(Math.round(item.written))
  if (!dur || !onGrid(item.written)) {
    const base = DURATION_BASES.reduce((best, b) =>
      Math.abs(Math.log2(192 / b) - Math.log2(Math.max(item.written, 1))) <
      Math.abs(Math.log2(192 / best) - Math.log2(Math.max(item.written, 1)))
        ? b
        : best,
    )
    dur = { base }
    report('approximated', 'grace note length written as the nearest note value')
  }
  return { ...item.event, dur }
}
