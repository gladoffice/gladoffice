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
  type InstrumentPreset,
  type MusicDoc,
  type VoiceNo,
  type NoteEvent,
} from './model'
import { keptVoiceProblem, playedTrack } from './played-track'
import { fallbackPreset, knownPreset } from './preset-compat'
import { parseChord, parseKey } from './theory'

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

export function checkScore(doc: MusicDoc): Issue[] {
  const issues: Issue[] = []
  const tracks = new Map(doc.tracks.map((t) => [t.id, t]))
  const range = (
    value: number,
    r: { min: number; max: number },
    message: string,
    extra: Partial<Issue> = {},
  ) => {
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
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((bar, b) => {
      const at = { section: section.id, bar: b + 1 }
      const length = contexts[b]!.ticks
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
        if (!parseChord(chord.symbol))
          issues.push({
            severity: 'error',
            code: 'unknown-chord',
            message: `unknown chord symbol "${chord.symbol}"`,
            value: chord.symbol,
            beat: chord.beat,
            ...at,
          })
      for (const [trackId, events] of Object.entries(bar.notes)) {
        const track = tracks.get(trackId)
        const marks: { start: number; event: NoteEvent; note: number; voice: VoiceNo }[] = []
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
            const main = own.slice(n + 1).find((next) => !next.grace)
            if (!main || main.pitch === null)
              issues.push({
                severity: 'warning',
                code: 'grace-dangling',
                message: 'a grace note with no note after it in its voice and bar is not played',
                note: n + 1,
                ...where,
              })
          })
          for (const timed of timeVoice(own))
            marks.push({ start: timed.start, event: timed.event, note: timed.index + 1, voice })
          if (!track) continue
          const preset = playedTrack(track).instrument.preset
          const [low, high] = STANDARD_RANGES[preset] ?? PRESETS[preset].range
          own.forEach((e, n) => {
            const out = eventPitches(e).find((p) => p < low || p > high)
            if (out !== undefined)
              issues.push({
                severity: 'warning',
                code: 'out-of-range',
                message: `pitch ${out} is outside ${track.instrument.preset}'s range ${low}-${high}`,
                value: out,
                min: low,
                max: high,
                preset: track.instrument.preset,
                note: n + 1,
                ...where,
              })
          })
        }
        marks.sort((x, y) => x.start - y.start)
        for (const { event, note, voice } of marks) {
          for (const k of event.slur?.end ?? []) slurs.delete(`${trackId}:${k}`)
          for (const k of event.slur?.start ?? [])
            slurs.set(`${trackId}:${k}`, {
              severity: 'warning',
              code: 'slur-open',
              message: `slur ${k} has no end`,
              track: trackId,
              note,
              value: k,
              ...at,
              ...(voice !== 1 ? { voice } : {}),
            })
          if (event.dyn || event.hairpin) hairpins.delete(trackId)
          if (event.hairpin === 'cresc' || event.hairpin === 'dim')
            hairpins.set(trackId, {
              severity: 'warning',
              code: 'hairpin-open',
              message: `the ${event.hairpin === 'cresc' ? 'crescendo' : 'diminuendo'} has no end (a "end" hairpin or a dynamic)`,
              track: trackId,
              note,
              ...at,
              ...(voice !== 1 ? { voice } : {}),
            })
        }
      }
    })
  }
  issues.push(...hairpins.values(), ...slurs.values())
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
