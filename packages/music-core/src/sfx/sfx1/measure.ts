// SPDX-License-Identifier: Apache-2.0
/**
 * The checks every SFX1 sound must pass (TASK.md, section 5), shared by each recipe's unit
 * test (expect-sound.ts) and by tools/validate.mjs, so both judge a sound the same way.
 * `checkSound` renders a recipe and returns its measurements, errors and warnings.
 */
import { CEILING, TARGET_LUFS, laptopLoudness, loudness } from '../dsp'
import { finished, renderRaw } from './render'
import { SFX_CATEGORIES } from '../list'
import type { Sfx1Module } from './types'

/** a one-shot lasts at most this long */
const MAX_ONE_SHOT = 3.5
/** a loop lasts this long */
const LOOP_SECONDS = [4, 10] as const
/** quieter than this (10 ms RMS, dBFS) is silence */
const SILENCE_DB = -60
/** the longest silence allowed at the start, inside and at the end of a one-shot (seconds) */
const MAX_LEAD = 0.05
const MAX_GAP = 0.4
const MAX_TAIL = 0.3
/** the longest silence inside a loop */
const MAX_LOOP_GAP = 0.1
/** consecutive samples at the raw peak that count as a flat top (hard clipping) */
const FLAT_TOP = 4
/** the largest jump at a loop's join (dB), unless a beat's stroke starts there */
const MAX_SEAM_JUMP = 6
/** this many rises inside the loop, as large as the one at its join, make a beat */
const BEAT_RISES = 3
/** a perfectly regular beat rises as much at its join as inside: rounding must not decide (dB) */
const SAME_RISE = 0.1
/** a laptop loudness under this is a warning */
const LAPTOP_WARN = -30

const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity)

function peak(x: ArrayLike<number>): number {
  let p = 0
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]!))
  return p
}

export function rms(x: ArrayLike<number>, from = 0, to = x.length): number {
  let s = 0
  for (let i = from; i < to; i++) s += x[i]! ** 2
  return to > from ? Math.sqrt(s / (to - from)) : 0
}

function mean(x: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < x.length; i++) s += x[i]!
  return s / x.length
}

/** the longest run of samples within 1e-9 (relative) of the peak */
function flatTop(x: ArrayLike<number>): number {
  const top = peak(x)
  if (!top) return 0
  let run = 0
  let most = 0
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) >= top * (1 - 1e-9)) most = Math.max(most, ++run)
    else run = 0
  }
  return most
}

/** 10 ms frames: true where the frame's RMS is under SILENCE_DB */
function silentFrames(x: ArrayLike<number>, sr: number): boolean[] {
  const hop = Math.max(1, Math.round(0.01 * sr))
  const out: boolean[] = []
  for (let at = 0; at < x.length; at += hop)
    out.push(db(rms(x, at, Math.min(x.length, at + hop))) < SILENCE_DB)
  return out
}

/** seconds of silence at the start, the longest inside and at the end */
function silences(x: ArrayLike<number>, sr: number): { lead: number; gap: number; tail: number } {
  const frames = silentFrames(x, sr)
  const hop = Math.max(1, Math.round(0.01 * sr)) / sr
  let lead = 0
  while (lead < frames.length && frames[lead]) lead++
  if (lead === frames.length) return { lead: lead * hop, gap: 0, tail: 0 }
  let tail = 0
  while (frames[frames.length - 1 - tail]) tail++
  let gap = 0
  let run = 0
  for (let i = lead; i < frames.length - tail; i++) {
    if (frames[i]) gap = Math.max(gap, ++run)
    else run = 0
  }
  return { lead: lead * hop, gap: gap * hop, tail: tail * hop }
}

/** the 99th percentile of |x[i+1] − x[i]| */
function stepP99(x: ArrayLike<number>): number {
  const d = new Float64Array(x.length - 1)
  for (let i = 0; i < d.length; i++) d[i] = Math.abs(x[i + 1]! - x[i]!)
  d.sort()
  return d[Math.floor(0.99 * (d.length - 1))]!
}

/** RMS of the first difference (a brightness measure) over [from, to) */
export function slopeRms(x: ArrayLike<number>, from: number, to: number): number {
  let s = 0
  for (let i = Math.max(1, from); i < to; i++) s += (x[i]! - x[i - 1]!) ** 2
  return Math.sqrt(s / Math.max(1, to - Math.max(1, from)))
}

/** quieter than this (RMS) counts as this, so that a pause is no endless jump */
const FLOOR = 1e-5

/**
 * Whether a rise of `rise` dB at the join is a stroke of the loop's own beat: `v` rises as much
 * between neighbouring windows of `w` samples in several places. A fall never is one.
 */
function isStroke(v: ArrayLike<number>, w: number, rise: number): boolean {
  if (rise <= MAX_SEAM_JUMP) return false
  const sum = new Float64Array(v.length + 1)
  for (let i = 0; i < v.length; i++) sum[i + 1] = sum[i]! + v[i]! ** 2
  const level = (at: number) =>
    db(Math.max(FLOOR, Math.sqrt(Math.max(0, sum[at + w]! - sum[at]!) / w)))
  let rises = 0
  for (let at = 0; at + 2 * w <= v.length; at++)
    if (level(at + w) - level(at) >= rise - SAME_RISE) {
      rises++
      // past both windows, so that one stroke counts once
      at += 2 * w
    }
  return rises >= BEAT_RISES
}

/**
 * The join of a loop: the step from the last sample to the first against the loop's own
 * 99th-percentile step, and the level and brightness of the 50 ms before and after the join.
 */
export function loopSeam(x: ArrayLike<number>, sr: number) {
  const n = x.length
  const w = Math.round(0.05 * sr)
  const jump = Math.abs(x[0]! - x[n - 1]!)
  const p99 = stepP99(x)
  const all = rms(x)
  const head = rms(x, 0, w)
  const tail = rms(x, n - w, n)
  const slope = Float64Array.from({ length: n - 1 }, (_, i) => x[i + 1]! - x[i]!)
  const levelRise = db(head) - db(tail)
  const brightRise = db(slopeRms(x, 0, w)) - db(slopeRms(x, n - w, n))
  return {
    jump,
    p99,
    /** jump ÷ the 99th-percentile step: under 1.5 is a seamless join */
    ratio: jump / Math.max(p99, 1e-9),
    /** dB between the 50 ms after and before the join */
    levelDb: Math.abs(levelRise),
    brightDb: Math.abs(brightRise),
    /** the jump is a stroke of the loop's own beat, which starts at the join */
    levelStroke: isStroke(x, w, levelRise),
    brightStroke: isStroke(slope, w, brightRise),
    /** dB of the quieter end under the whole loop's RMS */
    endsDb: db(all) - db(Math.min(head, tail)),
  }
}

interface SoundCheck {
  errors: string[]
  warnings: string[]
  metrics: {
    samples: number
    seconds: number
    peakDb: number
    lufs: number
    laptopLufs: number
    dc: number
    flatTop: number
    lead: number
    gap: number
    tail: number
    seam?: ReturnType<typeof loopSeam>
    renderMs: number
  }
}

/** render `sound` at `sr` and check it; `x` and `raw` are the renders when given */
export function checkSound(sound: Sfx1Module, sr = 44_100): SoundCheck & { x: Float32Array } {
  const errors: string[] = []
  const warnings: string[] = []
  const { info } = sound
  const started = performance.now()
  const raw = renderRaw(sound, sr)
  const x = finished(sound, raw.slice(), sr)
  const renderMs = performance.now() - started
  const want = Math.round(info.seconds * sr)

  // the row
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(info.id))
    errors.push(`id ${info.id}: lower-case words joined by hyphens`)
  if (!(SFX_CATEGORIES as readonly string[]).includes(info.category))
    errors.push(`category ${info.category} is not one of ${SFX_CATEGORIES.join(', ')}`)
  if (info.file && !/^[a-z]+\.wav$/.test(info.file))
    errors.push(`file ${info.file}: letters only, then .wav`)
  if (!info.label || info.label.length > 24) errors.push('label: 1-24 characters')
  if (info.tags.length < 3 || info.tags.length > 8) errors.push('tags: 3-8 words')
  for (const t of info.tags)
    if (!/^[a-z][a-z -]*$/.test(t)) errors.push(`tag ${JSON.stringify(t)}: lower-case English`)
  if (info.loop) {
    if (info.seconds < LOOP_SECONDS[0] || info.seconds > LOOP_SECONDS[1])
      errors.push(`a loop lasts ${LOOP_SECONDS[0]}-${LOOP_SECONDS[1]} s, not ${info.seconds}`)
  } else if (!(info.seconds > 0 && info.seconds <= MAX_ONE_SHOT))
    errors.push(`a one-shot lasts at most ${MAX_ONE_SHOT} s, not ${info.seconds}`)

  // the raw signal
  if (raw.length !== want)
    errors.push(
      `the recipe returned ${raw.length} samples at ${sr} Hz, not ${want} (${info.seconds} s)`,
    )
  let finite = true
  for (const v of raw) if (!Number.isFinite(v)) finite = false
  if (!finite) errors.push('the recipe returned NaN or Infinity')
  const flat = finite ? flatTop(raw) : 0
  if (flat >= FLAT_TOP)
    errors.push(
      `clipping: ${flat} samples in a row at the raw peak (a hard clip or a flat top; soften it, e.g. tanh, or low-pass it)`,
    )
  if (finite && peak(raw) === 0) errors.push('the recipe returned silence')

  // the finished sound
  const top = peak(x)
  const lufs = loudness(x, sr)
  const dc = mean(x)
  if (top > CEILING + 1e-6) errors.push(`peak ${db(top).toFixed(2)} dBFS is above -1 dBFS`)
  if (db(top) < -12)
    errors.push(`peak ${db(top).toFixed(1)} dBFS: too quiet (normalised under -12 dBFS)`)
  const atCeiling = Math.abs(top - CEILING) < 1e-3
  if (atCeiling ? lufs > TARGET_LUFS + 0.1 : Math.abs(lufs - TARGET_LUFS) >= 0.5)
    errors.push(`loudness ${lufs.toFixed(2)} LUFS: not normalised to ${TARGET_LUFS}`)
  if (lufs <= TARGET_LUFS - 10)
    errors.push(`loudness ${lufs.toFixed(1)} LUFS: a few spikes and little body (a crest too high)`)
  if (Math.abs(dc) >= 2e-3) errors.push(`DC offset ${dc.toExponential(2)}`)
  const s = silences(x, sr)
  let seam: ReturnType<typeof loopSeam> | undefined
  if (info.loop) {
    if (s.lead + s.tail > 0 || s.gap > MAX_LOOP_GAP)
      errors.push(
        `silence in a loop: ${(Math.max(s.lead, s.gap, s.tail) * 1000).toFixed(0)} ms under ${SILENCE_DB} dBFS`,
      )
    seam = loopSeam(x, sr)
    if (seam.ratio >= 1.5)
      errors.push(
        `loop seam: a step of ${seam.jump.toExponential(2)} at the join, ${seam.ratio.toFixed(2)} × the loop's 99th-percentile step (a click)`,
      )
    if (seam.levelDb > MAX_SEAM_JUMP && !seam.levelStroke)
      errors.push(`loop seam: the level jumps ${seam.levelDb.toFixed(1)} dB at the join`)
    if (seam.brightDb > MAX_SEAM_JUMP && !seam.brightStroke)
      errors.push(`loop seam: the brightness jumps ${seam.brightDb.toFixed(1)} dB at the join`)
    if (seam.endsDb > 12)
      errors.push(
        `loop seam: an end is ${seam.endsDb.toFixed(1)} dB under the loop (faded ends make a hole)`,
      )
  } else {
    if (Math.abs(x[0]!) >= 1e-4 || Math.abs(x[x.length - 1]!) >= 1e-4)
      errors.push('the first or last sample is not 0 (finish fades both)')
    if (top > 0) {
      if (peak(x.subarray(0, Math.round(sr * 0.00025))) / top >= 0.2)
        errors.push('a click at the start')
      if (peak(x.subarray(x.length - Math.round(sr * 0.001))) / top >= 0.02)
        errors.push('a click at the end')
    }
    if (s.lead > MAX_LEAD)
      errors.push(
        `${(s.lead * 1000).toFixed(0)} ms of silence at the start (at most ${MAX_LEAD * 1000})`,
      )
    if (s.gap > MAX_GAP)
      errors.push(`${(s.gap * 1000).toFixed(0)} ms of silence inside (at most ${MAX_GAP * 1000})`)
    if (s.tail > MAX_TAIL)
      errors.push(
        `${(s.tail * 1000).toFixed(0)} ms of silence at the end (at most ${MAX_TAIL * 1000}): shorten the sound`,
      )
  }
  const laptopLufs = laptopLoudness(x, sr)
  if (laptopLufs < LAPTOP_WARN)
    warnings.push(
      `laptop loudness ${laptopLufs.toFixed(1)} LUFS: nearly inaudible on small speakers (add content above 200 Hz)`,
    )
  if (renderMs > 3000)
    warnings.push(`render took ${(renderMs / 1000).toFixed(1)} s at ${sr} Hz (keep it under 3 s)`)

  return {
    x,
    errors,
    warnings,
    metrics: {
      samples: x.length,
      seconds: x.length / sr,
      peakDb: db(top),
      lufs,
      laptopLufs,
      dc,
      flatTop: flat,
      ...s,
      seam,
      renderMs,
    },
  }
}
