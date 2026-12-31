// SPDX-License-Identifier: Apache-2.0
/**
 * Frozen sounds (docs/spec/music/synthesizer.md, Frozen sounds): a compact fingerprint of
 * every instrument preset and every built-in sound effect, compared with the released
 * baseline (`tests/fixtures/sound-fingerprints.json`) by `tests/sound-fingerprints.test.ts`.
 * A fingerprint is the render's length, its RMS envelope in dB and its spectral centroid
 * in a few windows, rounded and compared with a tolerance, so floating-point noise does
 * not trip it and a changed sound does.
 *
 *   bun packages/music-core/tools/sound-fingerprint.ts --update
 *
 * adds the fingerprints of ids the baseline does not have yet: only for a new id or
 * version. It refuses when a released id's sound changed or an id is gone.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DRUM_PRESETS, PRESETS, PRESET_NAMES, defaultParams, type InstrumentPreset } from '../src'
import { renderVoice } from '../src/synth/voice-render'
import { mulberry32 } from '../src/synth/prng'
import { fft } from '../src/synth/spectral/noise'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { loadSfx, renderSfx } from '../src/sfx'
import { SFX_GROUPS } from '../src/sfx/groups'

/** the rate every fingerprint renders at: half the synthesizer's, twice as fast */
const SR = 22_050
const ENVELOPE = 8
const CENTROIDS = 4
const FRAME = 1024
/** a render shorter or longer than this many seconds, or a level this many dB off, fails */
const TOLERANCE = { seconds: 0.02, db: 0.75, centroid: 0.04 }
/** quieter than this (dB) is silence: its level and centroid are not compared */
const FLOOR = -70

export interface Fingerprint {
  /** seconds */
  length: number
  /** dB of each eighth */
  rms: number[]
  /** Hz in each quarter (0: silent) */
  centroid: number[]
}

export const BASELINE = join(import.meta.dirname, '../tests/fixtures/sound-fingerprints.json')
export const RULE =
  'a released instrument or sound effect id never changes its sound: give the improved ' +
  'sound a new id or a version suffix and keep the old one (docs/spec/music/synthesizer.md, ' +
  'Frozen sounds)'

const db = (x: number) => (x > 0 ? Math.max(FLOOR - 10, 20 * Math.log10(x)) : FLOOR - 10)

function fingerprint(x: ArrayLike<number>): Fingerprint {
  const n = x.length
  const rms: number[] = []
  for (let w = 0; w < ENVELOPE; w++) {
    const from = Math.floor((w * n) / ENVELOPE)
    const to = Math.max(from + 1, Math.floor(((w + 1) * n) / ENVELOPE))
    let sum = 0
    for (let i = from; i < to && i < n; i++) sum += x[i]! * x[i]!
    rms.push(Math.round(db(Math.sqrt(sum / (to - from))) * 10) / 10)
  }
  const centroid: number[] = []
  const re = new Float64Array(FRAME)
  const im = new Float64Array(FRAME)
  for (let w = 0; w < CENTROIDS; w++) {
    const from = Math.floor((w * n) / CENTROIDS)
    let energy = 0
    for (let i = 0; i < FRAME; i++) {
      const v = from + i < n ? x[from + i]! : 0
      re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME))
      im[i] = 0
      energy += v * v
    }
    if (db(Math.sqrt(energy / FRAME)) < FLOOR) {
      centroid.push(0)
      continue
    }
    fft(re, im)
    let weighted = 0
    let total = 0
    for (let k = 1; k < FRAME / 2; k++) {
      const m = Math.hypot(re[k]!, im[k]!)
      weighted += m * ((k * SR) / FRAME)
      total += m
    }
    centroid.push(total > 0 ? Math.round(weighted / total) : 0)
  }
  return { length: Math.round((n / SR) * 100) / 100, rms, centroid }
}

/** a preset's hit: one note in the middle of its range (a drum's own note), held 0.4 s */
function instrumentSound(preset: InstrumentPreset): Float64Array {
  const [lo, hi] = PRESETS[preset].range
  const midi = DRUM_PRESETS.includes(preset) ? 60 : Math.round((lo + hi) / 2)
  return renderVoice(preset, defaultParams(preset), [midi], 0.4, 0.8, SR, mulberry32(1))
}

/** every instrument (`instrument:<preset>`) and sound effect (`sfx:<id>`) by its group */
export const FINGERPRINT_GROUPS: Readonly<Record<string, readonly string[]>> = {
  // not `instruments`: a group of sound effects has that name
  presets: PRESET_NAMES.map((preset) => `instrument:${preset}`),
  ...Object.fromEntries(
    Object.entries(SFX_GROUPS).map(([group, ids]) => [group, ids.map((id) => `sfx:${id}`)]),
  ),
}

/** the fingerprints of one group of `FINGERPRINT_GROUPS` */
export async function soundFingerprints(group: string): Promise<Record<string, Fingerprint>> {
  loadDataFromDisk()
  const out: Record<string, Fingerprint> = {}
  if (group === 'presets') {
    for (const preset of PRESET_NAMES)
      out[`instrument:${preset}`] = fingerprint(instrumentSound(preset))
    return out
  }
  const ids = SFX_GROUPS[group as keyof typeof SFX_GROUPS]
  await loadSfx(ids)
  for (const id of ids) out[`sfx:${id}`] = fingerprint(renderSfx(id, SR, { cache: false }))
  return out
}

/** what differs between `now` and `released` beyond the tolerance, one line per id */
export function soundChanges(
  released: Record<string, Fingerprint>,
  now: Record<string, Fingerprint>,
): string[] {
  const out: string[] = []
  for (const [id, was] of Object.entries(released)) {
    const is = now[id]
    if (!is) {
      out.push(`${id}: gone`)
      continue
    }
    const why: string[] = []
    if (Math.abs(is.length - was.length) > TOLERANCE.seconds)
      why.push(`length ${was.length} s → ${is.length} s`)
    was.rms.forEach((v, i) => {
      const w = is.rms[i]!
      if ((v > FLOOR || w > FLOOR) && Math.abs(w - v) > TOLERANCE.db)
        why.push(`level ${i + 1}/${ENVELOPE} ${v} → ${w} dB`)
    })
    was.centroid.forEach((v, i) => {
      const w = is.centroid[i]!
      if ((v > 0 || w > 0) && Math.abs(w - v) > TOLERANCE.centroid * Math.max(v, w))
        why.push(`centroid ${i + 1}/${CENTROIDS} ${v} → ${w} Hz`)
    })
    if (why.length) out.push(`${id}: ${why.join(', ')}`)
  }
  return out
}

export const readBaseline = (): Record<string, Fingerprint> =>
  JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Fingerprint>

if (import.meta.main) {
  if (!process.argv.includes('--update')) {
    console.error('usage: sound-fingerprint.ts --update (only for a new id or version)')
    process.exit(2)
  }
  let released: Record<string, Fingerprint> = {}
  try {
    released = readBaseline()
  } catch {
    // no baseline yet: every id is new
  }
  const now: Record<string, Fingerprint> = {}
  for (const group of Object.keys(FINGERPRINT_GROUPS))
    Object.assign(now, await soundFingerprints(group))
  const changed = soundChanges(released, now)
  if (changed.length) {
    console.error(`${changed.length} released sound(s) changed:\n${changed.join('\n')}\n${RULE}`)
    process.exit(1)
  }
  const added = Object.keys(now).filter((id) => !(id in released))
  const next = { ...released, ...Object.fromEntries(added.map((id) => [id, now[id]!])) }
  const sorted = Object.fromEntries(
    Object.keys(next)
      .sort()
      .map((id) => [id, next[id]!]),
  )
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + '\n')
  spawnSync('bunx', ['prettier', '--write', BASELINE], { stdio: 'inherit' })
  console.log(`${added.length} new id(s) added: ${added.join(', ') || 'none'}`)
}
