// SPDX-License-Identifier: Apache-2.0
/**
 * Score check (docs/spec/music.md, Check): what a well-formed score can still get wrong.
 * For the editor's issue list and the phase 2 `music_check`.
 */
import {
  BPM_RANGE,
  MASTER_RANGES,
  MIX_RANGES,
  PRESETS,
  REVERB_RANGES,
  TICKS_PER_QUARTER,
  paramSpecs,
  sectionContexts,
  timeVoice,
  voiceEvents,
  voicesIn,
  voiceTicks,
  eventPitches,
  type Bar,
  type InstrumentPreset,
  type MusicDoc,
  VOICE_NUMBERS,
  type VoiceNo,
  type NoteEvent,
  type Track,
} from './model'
import { keptVoiceProblem, playedTrack } from './played-track'
import { fallbackPreset, knownPreset } from './preset-compat'
import { stringName, trackTab } from './tab'
import { isChordSymbol, parseKey } from './theory'

/**
 * Where a real instrument's standard range reaches past its preset's sampled range, the range
 * the check allows (docs/spec/music/format-ops.md, Check; 2026-12-11): a classical score may
 * write them. The presets' own ranges stay, since sounds and their fingerprints are frozen.
 */
const STANDARD_RANGES: Partial<Record<InstrumentPreset, [number, number]>> = {
  // basses down to E2
  choir: [40, 84],
  // C♭1 to G♯7
  harp: [23, 104],
  // the low C extension
  doubleBass: [24, 67],
  stringSection: [24, 103],
  // tenor and bass trombone, B♭1 to F5
  trombone: [34, 77],
  // the A clarinet's C♯3
  clarinet: [49, 94],
}

/**
 * Standard sounding ranges of instruments that have no preset of their own, by part name: such
 * a part plays with a relative's sound, whose range says nothing about it.
 */
const PART_RANGES = new Map<string, [number, number]>([
  ['piccolo', [74, 108]],
  ['oboe', [58, 93]],
  ['english horn', [52, 84]],
  ['bass clarinet', [34, 77]],
  ['bassoon', [34, 77]],
  ['contrabassoon', [22, 62]],
  ['tenor tuba', [34, 77]],
])
/** The part numbers after a name: "Bassoon 2", "Bassoon I, II". */
const PART_NUMBERS = /(?:,? (?:[IVX]+|\d+))+$/

/** The range of the instrument a track's name says it is written for, when it borrows its sound. */
function partRange({ name }: Track, preset: InstrumentPreset): [number, number] | undefined {
  const part = name.replace(PART_NUMBERS, '').toLowerCase()
  // a hand of a keyboard piece, given to the choir
  if (preset === 'choir' && /^(?:left|right) hand$/.test(part)) return PRESETS.piano.range
  return PART_RANGES.get(part)
}

export type IssueCode =
  | 'bar-underfull'
  | 'bar-overfull'
  | 'out-of-range'
  | 'unknown-chord'
  | 'unknown-key'
  | 'param-range'
  | 'empty-form'
  | 'grace-dangling'
  | 'hairpin-open'
  | 'slur-open'
  | 'unknown-preset'
  | 'unused-param'
  | 'voice-unplayable'
  | 'tab-unplayable'

export interface Issue {
  severity: 'error' | 'warning'
  code: IssueCode
  /** English fallback for non-UI consumers. */
  message: string
  section?: string
  /** 1-based */
  bar?: number
  /** 1-based event of the bar's voice */
  note?: number
  track?: string
  /** the voice, when it is not 1 */
  voice?: Exclude<VoiceNo, 1>
  beat?: number
  value?: number | string
  min?: number
  max?: number
  preset?: InstrumentPreset
  scope?: 'tempo' | 'instrument' | 'mix' | 'reverb' | 'master'
  parameter?: string
}

/** ticks as sixteenths, to two decimals (tuplets give fractions) */
const sixteenths = (ticks: number) => Math.round((ticks * 400) / TICKS_PER_QUARTER) / 100

/** a cross-staff slur's end may lie this many bars after its start (editor.md, Bar context) */
const CROSS_STAFF_BARS = 12

/**
 * The open slurs still without an end once a start left over in its track takes the next
 * free, later end of its number on the neighbouring track of the same `part`, as the
 * drawing pairs a MusicXML cross-staff slur (score-model.md, Slurs).
 */
function crossStaffOpen(
  doc: MusicDoc,
  open: Map<string, Issue>,
  at: Map<Issue, { bar: number; start: number }>,
  ends: { track: string; n: number; bar: number; start: number }[],
): Issue[] {
  const index = new Map(doc.tracks.map((t, i) => [t.id, i]))
  return [...open.values()].filter((issue) => {
    const from = at.get(issue)!
    const k = index.get(issue.track!) ?? -1
    const part = doc.tracks[k]?.part
    if (part === undefined) return true
    const found = ends.findIndex((end) => {
      const j = index.get(end.track) ?? -1
      return (
        end.n === issue.value &&
        Math.abs(j - k) === 1 &&
        doc.tracks[j]!.part === part &&
        end.bar - from.bar <= CROSS_STAFF_BARS &&
        (end.bar > from.bar || (end.bar === from.bar && end.start >= from.start))
      )
    })
    if (found < 0) return true
    ends.splice(found, 1)
    return false
  })
}

/** The notes a track's tablature leaves out: no free string reaches them. */
function tabIssues(doc: MusicDoc, track: Track): Issue[] {
  const tabs = trackTab(doc, track)
  return doc.sections.flatMap((s) =>
    s.bars.flatMap((bar, b) =>
      VOICE_NUMBERS.flatMap((voice) =>
        voiceEvents(bar.notes[track.id] ?? [], voice).flatMap((e, i): Issue[] => {
          const lost = tabs.get(e)?.filter((n) => !n.string) ?? []
          if (!lost.length) return []
          return [
            {
              severity: 'warning',
              code: 'tab-unplayable',
              message: `${s.name} bar ${b + 1} note ${i + 1}: no free string plays ${lost.map((n) => stringName(n.pitch)).join(', ')}`,
              section: s.id,
              bar: b + 1,
              note: i + 1,
              track: track.id,
              ...(voice > 1 ? { voice: voice as Exclude<VoiceNo, 1> } : {}),
              value: lost[0]!.pitch,
            },
          ]
        }),
      ),
    ),
  )
}

/** Adds the issue of a value out of its range to `issues`. */
const rangeCheck =
  (issues: Issue[]) =>
  (value: number, r: { min: number; max: number }, message: string, extra: Partial<Issue> = {}) => {
    // a value out of range plays clamped; one that is not a number cannot play
    // (format-ops.md, File format)
    const finite = Number.isFinite(value)
    if (!finite || value < r.min || value > r.max)
      issues.push({
        severity: finite ? 'warning' : 'error',
        code: 'param-range',
        message: finite
          ? `${message} ${value} is outside ${r.min}-${r.max}`
          : `${message} is not a number`,
        value,
        min: r.min,
        max: r.max,
        ...extra,
      })
  }

/** The sounding range a track's notes are judged by, and whose it is: the part's or the preset's. */
function trackRange(track: Track) {
  const preset = playedTrack(track).instrument.preset
  const part = partRange(track, preset)
  const [low, high] = part ?? STANDARD_RANGES[preset] ?? PRESETS[preset].range
  const written = track.instrument.preset
  return part ? { low, high, of: track.name } : { low, high, of: written, preset: written }
}

/** What a bar says by itself: its own issues, and the events that open or close marks in others. */
interface BarCheck {
  issues: Issue[]
  marks: { track: string; start: number; event: NoteEvent; note: number; voice: VoiceNo }[]
}

function checkBar(
  bar: Bar,
  at: { section: string; bar: number },
  length: number,
  ranges: Map<string, ReturnType<typeof trackRange>>,
): BarCheck {
  const issues: Issue[] = []
  const range = rangeCheck(issues)
  const marked: BarCheck['marks'] = []
  if (bar.key && !parseKey(bar.key))
    issues.push({
      severity: 'error',
      code: 'unknown-key',
      message: `unknown key "${bar.key}"`,
      value: bar.key,
      ...at,
    })
  if (bar.tempo !== undefined) range(bar.tempo, BPM_RANGE, 'tempo', { ...at, scope: 'tempo' })
  if (bar.ramp) range(bar.ramp.bpm, BPM_RANGE, 'tempo', { ...at, scope: 'tempo' })
  for (const chord of bar.chords ?? [])
    if (!isChordSymbol(chord.symbol))
      issues.push({
        severity: 'error',
        code: 'unknown-chord',
        message: `unknown chord symbol "${chord.symbol}"`,
        value: chord.symbol,
        beat: chord.beat,
        ...at,
      })
  for (const [trackId, events] of Object.entries(bar.notes)) {
    const marks: BarCheck['marks'] = []
    for (const voice of voicesIn(events)) {
      const own = voiceEvents(events, voice)
      const where = { track: trackId, ...at, ...(voice !== 1 ? { voice } : {}) }
      const total = voiceTicks(own)
      if (total !== length)
        issues.push({
          severity: 'error',
          code: total < length ? 'bar-underfull' : 'bar-overfull',
          message: `${voice !== 1 ? `voice ${voice} of ` : ''}the bar holds ${total / TICKS_PER_QUARTER} of ${length / TICKS_PER_QUARTER} quarter beats`,
          value: sixteenths(total),
          max: sixteenths(length),
          ...where,
        })
      own.forEach((e, n) => {
        if (!e.grace) return
        const sounding = (e: NoteEvent | undefined) => !!e && e.pitch !== null
        // after-graces end the note before them (score-model.md, Grace notes)
        if (
          !sounding(own.slice(n + 1).find((next) => !next.grace)) &&
          !sounding(
            own
              .slice(0, n)
              .reverse()
              .find((before) => !before.grace),
          )
        )
          issues.push({
            severity: 'warning',
            code: 'grace-dangling',
            message: 'a grace note with no note after it in its voice and bar is not played',
            note: n + 1,
            ...where,
          })
      })
      for (const { start, event, index } of timeVoice(own))
        if (event.slur || event.dyn || event.hairpin)
          marks.push({ track: trackId, start, event, note: index + 1, voice })
      const range = ranges.get(trackId)
      if (!range) continue
      const { low, high, of, ...preset } = range
      own.forEach((e, n) => {
        const out = eventPitches(e).find((p) => p < low || p > high)
        if (out !== undefined)
          issues.push({
            severity: 'warning',
            code: 'out-of-range',
            message: `pitch ${out} is outside ${of}'s range ${low}-${high}`,
            value: out,
            min: low,
            max: high,
            ...preset,
            note: n + 1,
            ...where,
          })
      })
    }
    marked.push(...marks.sort((x, y) => x.start - y.start))
  }
  return { issues, marks: marked }
}

/** Each bar's own check, for the next check of a score that has the same bar. */
export type KeptChecks = WeakMap<Bar, BarCheck & { at: string; ranges: string }>

/**
 * `kept`: given by a caller that never writes into a score, such as the editor, whose edits
 * share the bars they leave alone (format-ops.md, Op catalog).
 */
export function checkScore(doc: MusicDoc, kept: KeptChecks = new WeakMap()): Issue[] {
  const issues: Issue[] = []
  const range = rangeCheck(issues)
  const ranges = new Map(doc.tracks.map((t) => [t.id, trackRange(t)]))
  const rangesText = JSON.stringify([...ranges])
  if (!doc.form.length)
    issues.push({ severity: 'error', code: 'empty-form', message: 'the form plays no section' })
  if (!parseKey(doc.global.key))
    issues.push({
      severity: 'error',
      code: 'unknown-key',
      message: `unknown key "${doc.global.key}"`,
      value: doc.global.key,
    })
  range(doc.global.bpm, BPM_RANGE, 'tempo', { scope: 'tempo' })
  /** an open hairpin per track, in written order */
  const hairpins = new Map<string, Issue>()
  /** open slurs per track and number, in written order */
  const slurs = new Map<string, Issue>()
  /** where each open slur starts, and the ends no start in their track took */
  const slurAt = new Map<Issue, { bar: number; start: number }>()
  const looseEnds: { track: string; n: number; bar: number; start: number }[] = []
  let scoreBar = -1
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((bar, b) => {
      scoreBar++
      const at = { section: section.id, bar: b + 1 }
      const length = contexts[b]!.ticks
      const place = `${section.id}|${b}|${length}`
      let own = kept.get(bar)
      if (own?.at !== place || own.ranges !== rangesText) {
        own = { at: place, ranges: rangesText, ...checkBar(bar, at, length, ranges) }
        kept.set(bar, own)
      }
      issues.push(...own.issues)
      for (const { track, event, note, voice, start } of own.marks) {
        for (const k of event.slur?.end ?? [])
          if (!slurs.delete(`${track}:${k}`)) looseEnds.push({ track, n: k, bar: scoreBar, start })
        for (const k of event.slur?.start ?? []) {
          const issue: Issue = {
            severity: 'warning',
            code: 'slur-open',
            message: `slur ${k} has no end`,
            track,
            note,
            value: k,
            ...at,
            ...(voice !== 1 ? { voice } : {}),
          }
          slurs.set(`${track}:${k}`, issue)
          slurAt.set(issue, { bar: scoreBar, start })
        }
        if (event.dyn || event.hairpin) hairpins.delete(track)
        if (event.hairpin === 'cresc' || event.hairpin === 'dim')
          hairpins.set(track, {
            severity: 'warning',
            code: 'hairpin-open',
            message: `the ${event.hairpin === 'cresc' ? 'crescendo' : 'diminuendo'} has no end (a "end" hairpin or a dynamic)`,
            track,
            note,
            ...at,
            ...(voice !== 1 ? { voice } : {}),
          })
      }
    })
  }
  issues.push(...hairpins.values(), ...crossStaffOpen(doc, slurs, slurAt, looseEnds))
  for (const track of doc.tracks) {
    // an instrument a later version renamed or removed (format-ops.md, File format)
    const { preset, params, voice } = track.instrument
    // a kept sound this version cannot play (format-ops.md, File format › Kept instrument sounds)
    const problem = keptVoiceProblem(track)
    if (problem) {
      const played = playedTrack(track).instrument.preset
      issues.push({
        severity: 'warning',
        code: 'voice-unplayable',
        message:
          problem.reason === 'sampler'
            ? `this file uses sampled instruments, which this version cannot play yet; the track plays as ${played}`
            : problem.reason === 'node'
              ? `the kept sound uses “${problem.detail}”, which this version does not have; the track plays as ${played}`
              : `the kept sound needs a newer GladOffice (engine ${problem.detail}); the track plays as ${played}`,
        track: track.id,
        preset: played,
        value: problem.reason,
        parameter: problem.detail,
      })
    }
    // a kept voice this version plays sounds as written, whatever its preset's name
    const playsKept = !!voice && !problem
    if (playsKept) {
      for (const name of Object.keys(params))
        if (!Object.hasOwn(voice.params, name))
          issues.push({
            severity: 'warning',
            code: 'unused-param',
            message: `parameter “${name}” of preset ${preset} is no longer used`,
            track: track.id,
            preset,
            parameter: name,
          })
    } else if (!knownPreset(preset)) {
      const fallback = fallbackPreset(track)
      issues.push({
        severity: 'warning',
        code: 'unknown-preset',
        message: `preset “${preset}” is not known here; the track plays as ${fallback}`,
        track: track.id,
        preset,
        value: fallback,
      })
    } else
      for (const name of Object.keys(params))
        if (!Object.hasOwn(paramSpecs(preset), name))
          issues.push({
            severity: 'warning',
            code: 'unused-param',
            message: `parameter “${name}” of preset ${preset} is no longer used`,
            track: track.id,
            preset,
            parameter: name,
          })
    // the written values, against a playable kept voice's ranges or the preset's: an unknown
    // preset's own are not this version's to judge
    const specs = playsKept ? voice.params : paramSpecs(preset)
    for (const [name, value] of Object.entries(playsKept || knownPreset(preset) ? params : {})) {
      const spec = Object.hasOwn(specs, name) ? specs[name] : undefined
      if (spec)
        range(value, spec, `${track.name}: ${name}`, {
          track: track.id,
          scope: 'instrument',
          parameter: name,
        })
    }
    range(track.mix.gainDb, MIX_RANGES.gainDb, `${track.name}: gain`, {
      track: track.id,
      scope: 'mix',
      parameter: 'gainDb',
    })
    range(track.mix.pan, MIX_RANGES.pan, `${track.name}: pan`, {
      track: track.id,
      scope: 'mix',
      parameter: 'pan',
    })
    range(track.mix.reverbSend, MIX_RANGES.reverbSend, `${track.name}: reverb send`, {
      track: track.id,
      scope: 'mix',
      parameter: 'reverbSend',
    })
  }
  for (const track of doc.tracks) if (track.tab) issues.push(...tabIssues(doc, track))
  const { reverb } = doc.master
  for (const [name, r] of Object.entries(REVERB_RANGES))
    range(reverb[name as keyof typeof reverb], r, `reverb ${name}`, {
      scope: 'reverb',
      parameter: name,
    })
  range(doc.master.driveDb, MASTER_RANGES.driveDb, 'master drive', {
    scope: 'master',
    parameter: 'driveDb',
  })
  range(doc.master.gainDb, MASTER_RANGES.gainDb, 'master gain', {
    scope: 'master',
    parameter: 'gainDb',
  })
  if (doc.master.compression !== undefined)
    range(doc.master.compression, MASTER_RANGES.compression, 'master compression', {
      scope: 'master',
      parameter: 'compression',
    })
  return issues
}
