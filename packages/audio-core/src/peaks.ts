// SPDX-License-Identifier: Apache-2.0
/**
 * Peaks for the waveform (docs/spec/audio.md, Editor): the lowest and highest sample of
 * every channel in each pixel column. A buffer's 256-sample summary is computed once, so a
 * whole long file draws quickly.
 */
import { atOnce } from '@gladoffice/platform/slices'
import { isSilent, type Clip } from './model'

const BLOCK = 256
const summaries = new WeakMap<Float32Array, Float32Array>()

function summary(x: Float32Array): Float32Array {
  return summaries.get(x) ?? atOnce(summarySteps(x))
}

/** a channel's summary made ahead, a step at a time: the first drawing of a long sound needs it */
export function* summarySteps(x: Float32Array): Generator<void, Float32Array> {
  let s = summaries.get(x)
  if (!s) {
    s = new Float32Array(Math.ceil(x.length / BLOCK) * 2)
    for (let b = 0; b * BLOCK < x.length; b++) {
      if (b % 0x100 === 0xff) yield
      let lo = Infinity,
        hi = -Infinity
      for (let i = b * BLOCK, end = Math.min(x.length, i + BLOCK); i < end; i++) {
        const v = x[i]!
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      s[2 * b] = lo
      s[2 * b + 1] = hi
    }
    summaries.set(x, s)
  }
  return s
}

/** [lo, hi] of x[a, b) into out at `at` */
function span(x: Float32Array, a: number, b: number, out: Float32Array, at: number): void {
  let lo = out[at]!,
    hi = out[at + 1]!
  let i = a
  if (b - a > 2 * BLOCK) {
    const s = summary(x)
    for (; i % BLOCK; i++) {
      lo = Math.min(lo, x[i]!)
      hi = Math.max(hi, x[i]!)
    }
    for (; i + BLOCK <= b; i += BLOCK) {
      lo = Math.min(lo, s[(2 * i) / BLOCK]!)
      hi = Math.max(hi, s[(2 * i) / BLOCK + 1]!)
    }
  }
  for (; i < b; i++) {
    lo = Math.min(lo, x[i]!)
    hi = Math.max(hi, x[i]!)
  }
  out[at] = lo
  out[at + 1] = hi
}

/** `columns` pairs of (lowest, highest) over the timeline's [from, to); 0, 0 where silent */
export function peaks(
  clips: readonly Clip[],
  from: number,
  to: number,
  columns: number,
): Float32Array {
  const out = new Float32Array(columns * 2)
  for (let i = 0; i < columns; i++) {
    out[2 * i] = Infinity
    out[2 * i + 1] = -Infinity
  }
  const per = (to - from) / columns
  for (const clip of clips) {
    const first = Math.max(0, Math.floor((clip.at - from) / per))
    const last = Math.min(columns, Math.ceil((clip.at + clip.length - from) / per))
    for (let col = first; col < last; col++) {
      const a = Math.max(clip.at, Math.floor(from + col * per))
      const b = Math.min(clip.at + clip.length, Math.max(a + 1, Math.floor(from + (col + 1) * per)))
      if (a >= b) continue
      // a silence holds no samples: zero
      if (isSilent(clip.source)) {
        out[2 * col] = Math.min(out[2 * col]!, 0)
        out[2 * col + 1] = Math.max(out[2 * col + 1]!, 0)
      } else
        for (const x of clip.source)
          span(x, clip.offset + a - clip.at, clip.offset + b - clip.at, out, 2 * col)
    }
  }
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i]!)) out[i] = 0
  return out
}
