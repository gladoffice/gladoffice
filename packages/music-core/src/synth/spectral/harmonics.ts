// SPDX-License-Identifier: Apache-2.0
/**
 * A held voice's nearly harmonic spectrum as moving band-limited wavetables. Every
 * partial keeps its own phase and tiny tuning deviation; two tables interpolate its
 * envelope and phase between control points. This avoids a full oscillator per partial
 * per output sample. The control interval is at most 93 ms and at most 4 dB of relative envelope
 * change. Table resolution follows each harmonic's level, bounding interpolation error
 * without spending most of a bass note on inaudible high partials.
 */
import { SILENT_DB } from './format'
import { fft } from './noise'
import { prepareTables, tableBlock } from './kernel'

interface Partial {
  w0: number
  phase: number
  db: number[]
  end: number
}

export function addHarmonicTables(
  out: Float64Array,
  partials: Partial[],
  ks: number[],
  at: number[],
  vibrato: Float64Array | null,
  baseW: number,
  resolution = 48,
) {
  at = at.map(Math.round)
  const top = Math.max(...partials.map((partial) => Math.max(...partial.db)))
  const bandwidth = Math.max(
    ...partials.map((partial, i) => ks[i]! * 10 ** ((Math.max(...partial.db) - top) / 40)),
  )
  const size = Math.min(
    4096,
    2 ** Math.ceil(Math.log2(Math.max(128, 2 * Math.max(...ks) + 2, resolution * bandwidth))),
  )
  const mask = size - 1
  const a = new Float64Array(size)
  const b = new Float64Array(size)
  const im = new Float64Array(size)
  const phaseAtBlock = new Float64Array(Math.ceil(out.length / 64) + 1)
  for (let block = 1; block < phaseAtBlock.length; block++)
    phaseAtBlock[block] = phaseAtBlock[block - 1]! + 64 * baseW * (vibrato?.[block - 1] ?? 1)
  const phaseAt = (t: number) => phaseAtBlock[t >> 6]! + (t & 63) * baseW * (vibrato?.[t >> 6] ?? 1)
  const level = (db: number) => (db <= SILENT_DB ? -160 : db)
  let reference0 = 0
  let reference1 = 0
  const referenceAt = (t: number, segment: number) =>
    reference0 +
    ((reference1 - reference0) * (t - at[segment]!)) / (at[segment + 1]! - at[segment]!)
  const table = (into: Float64Array, t: number, segment: number) => {
    const wave = into
    wave.fill(0)
    im.fill(0)
    const u = (t - at[segment]!) / (at[segment + 1]! - at[segment]!)
    const phase = phaseAt(t)
    for (let index = 0; index < partials.length; index++) {
      const p = partials[index]!
      if (t > p.end) continue
      const db = level(p.db[segment]!) + u * (level(p.db[segment + 1]!) - level(p.db[segment]!))
      const amplitude = 10 ** ((db - referenceAt(t, segment)) / 20)
      const k = ks[index]!
      const angle = p.phase + (p.w0 / baseW - k) * phase
      const re = 0.5 * amplitude * Math.sin(angle)
      const imaginary = -0.5 * amplitude * Math.cos(angle)
      wave[k] = re
      im[k] = imaginary
      wave[size - k] = re
      im[size - k] = -imaginary
    }
    fft(wave, im, true)
  }
  let current = a
  let next = b
  let position = 0
  const end = Math.min(out.length, Math.max(...partials.map((p) => p.end)))
  const audibleTop = Math.max(...partials.map((p) => Math.max(...p.db)))
  let ready = false
  for (let segment = 0; segment + 1 < at.length; segment++) {
    const start = Math.round(at[segment]!)
    const finish = Math.min(end, Math.round(at[segment + 1]!))
    if (finish <= start) continue
    reference0 = Math.max(...partials.map((p) => level(p.db[segment]!)))
    reference1 = Math.max(...partials.map((p) => level(p.db[segment + 1]!)))
    const envelopeStep =
      10 ** ((reference1 - reference0) / (20 * (at[segment + 1]! - at[segment]!)))
    let change = 0
    for (const p of partials)
      if (p.end > start && Math.max(p.db[segment]!, p.db[segment + 1]!) >= audibleTop - 50)
        change = Math.max(
          change,
          Math.abs(level(p.db[segment + 1]!) - reference1 - (level(p.db[segment]!) - reference0)),
        )
    const step = Math.max(
      16,
      Math.min(4096, Math.floor((4 * (finish - start)) / Math.max(4, change))),
    )
    if (!ready) {
      table(current, start, segment)
      ready = true
    }
    for (let lo = start; lo < finish;) {
      const hi = Math.min(finish, lo + step)
      table(next, hi, segment)
      prepareTables(current, next)
      const mixStep = 1 / (hi - lo)
      let mix = 0
      for (let block = lo; block < hi;) {
        const to = vibrato ? Math.min(hi, ((block >> 6) + 1) * 64) : hi
        const increment = ((baseW * size) / (2 * Math.PI)) * (vibrato?.[block >> 6] ?? 1)
        position = tableBlock(
          out,
          block,
          to,
          mask,
          position,
          increment,
          mix,
          mixStep,
          10 ** (referenceAt(block, segment) / 20),
          envelopeStep,
        )
        mix += (to - block) * mixStep
        block = to
      }
      const swap = current
      current = next
      next = swap
      lo = hi
    }
  }
}
