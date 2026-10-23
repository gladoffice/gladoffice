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
  barTicks,
  durationTicks,
  effectiveParams,
  paramSpecs,
  type MusicDoc,
} from './model'
import { parseChord, parseKey } from './theory'

export type IssueCode =
  | 'bar-underfull'
  | 'bar-overfull'
  | 'out-of-range'
  | 'unknown-chord'
  | 'unknown-key'
  | 'param-range'
  | 'empty-form'

export interface Issue {
  severity: 'error' | 'warning'
  code: IssueCode
  message: string
  section?: string
  /** 1-based */
  bar?: number
  /** 1-based event of the bar */
  note?: number
  track?: string
}

export function checkScore(doc: MusicDoc): Issue[] {
  const issues: Issue[] = []
  const length = barTicks(doc.global.timeSig)
  const tracks = new Map(doc.tracks.map((t) => [t.id, t]))
  const range = (
    value: number,
    r: { min: number; max: number },
    message: string,
    extra: Partial<Issue> = {},
  ) => {
    if (value < r.min || value > r.max)
      issues.push({
        severity: 'error',
        code: 'param-range',
        message: `${message} ${value} is outside ${r.min}-${r.max}`,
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
    })
  range(doc.global.bpm, BPM_RANGE, 'tempo')
  for (const section of doc.sections)
    section.bars.forEach((bar, b) => {
      const at = { section: section.id, bar: b + 1 }
      for (const chord of bar.chords ?? [])
        if (!parseChord(chord.symbol))
          issues.push({
            severity: 'error',
            code: 'unknown-chord',
            message: `unknown chord symbol "${chord.symbol}"`,
            ...at,
          })
      for (const [trackId, events] of Object.entries(bar.notes)) {
        const total = events.reduce((sum, e) => sum + durationTicks(e.dur), 0)
        if (total !== length)
          issues.push({
            severity: 'error',
            code: total < length ? 'bar-underfull' : 'bar-overfull',
            message: `the bar holds ${total} of ${length} sixteenths`,
            track: trackId,
            ...at,
          })
        const track = tracks.get(trackId)
        if (!track) continue
        const [low, high] = PRESETS[track.instrument.preset].range
        events.forEach((e, n) => {
          if (e.pitch !== null && (e.pitch < low || e.pitch > high))
            issues.push({
              severity: 'warning',
              code: 'out-of-range',
              message: `pitch ${e.pitch} is outside ${track.instrument.preset}'s range ${low}-${high}`,
              track: trackId,
              note: n + 1,
              ...at,
            })
        })
      }
    })
  for (const track of doc.tracks) {
    const specs = paramSpecs(track.instrument.preset)
    for (const [name, value] of Object.entries(effectiveParams(track))) {
      const spec = specs[name]
      if (spec) range(value, spec, `${track.name}: ${name}`, { track: track.id })
    }
    range(track.mix.gainDb, MIX_RANGES.gainDb, `${track.name}: gain`, { track: track.id })
    range(track.mix.pan, MIX_RANGES.pan, `${track.name}: pan`, { track: track.id })
    range(track.mix.reverbSend, MIX_RANGES.reverbSend, `${track.name}: reverb send`, {
      track: track.id,
    })
  }
  const { reverb } = doc.master
  for (const [name, r] of Object.entries(REVERB_RANGES))
    range(reverb[name as keyof typeof reverb], r, `reverb ${name}`)
  range(doc.master.driveDb, MASTER_RANGES.driveDb, 'master drive')
  range(doc.master.gainDb, MASTER_RANGES.gainDb, 'master gain')
  return issues
}
