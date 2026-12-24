// SPDX-License-Identifier: Apache-2.0
// Speech regions by Silero VAD and the ≤ 30 s windows Whisper reads (docs/spec/stt.md, 2).
// Whisper invents text over silence and music, so it only ever sees the speech.
import { nextTask } from '@gladoffice/platform/yield-to-main'
import type { VadModel } from './model'
import { SAMPLE_RATE, WINDOW_SAMPLES } from './mel'

export const FRAME = 512
const CONTEXT = 64
const ON = 0.5
const OFF = 0.35
const MIN_SPEECH = (0.25 * SAMPLE_RATE) / FRAME
const MIN_SILENCE = (0.1 * SAMPLE_RATE) / FRAME
const PAD = 0.2 * SAMPLE_RATE
/** padded regions further apart than this never share a window, so Whisper never hears the gap */
const MAX_GAP = 1.5 * SAMPLE_RATE

/** a span of samples, `end` excluded */
interface Span {
  start: number
  end: number
}

/** each frame's speech probability; `onProgress` hears the share done */
export async function speechProbabilities(
  vad: VadModel,
  audio: Float32Array,
  signal?: AbortSignal,
  onProgress?: (done: number) => void,
): Promise<Float32Array> {
  const count = Math.ceil(audio.length / FRAME)
  const out = new Float32Array(count)
  let state: Float32Array = new Float32Array(2 * 128)
  const input = new Float32Array(CONTEXT + FRAME)
  for (let f = 0; f < count; f++) {
    if (f % 256 === 0) {
      onProgress?.(f / count)
      // a model's run holds the worker's thread: Cancel, a message, is heard between tasks
      await nextTask()
      signal?.throwIfAborted()
    }
    input.copyWithin(0, FRAME)
    input.fill(0, CONTEXT)
    input.set(audio.subarray(f * FRAME, (f + 1) * FRAME), CONTEXT)
    const result = await vad.run(input.slice(), state)
    out[f] = result.p
    state = result.state
  }
  return out
}

/** speech regions in samples: hysteresis, short silences bridged, short speech dropped, padded */
export function speechRegions(probs: Float32Array, length: number): Span[] {
  const frames: Span[] = []
  let start = -1
  let quiet = 0
  for (let f = 0; f < probs.length; f++) {
    const p = probs[f]!
    if (start < 0) {
      if (p >= ON) [start, quiet] = [f, 0]
      continue
    }
    quiet = p < OFF ? quiet + 1 : 0
    if (quiet >= MIN_SILENCE) {
      frames.push({ start, end: f - quiet + 1 })
      start = -1
    }
  }
  if (start >= 0) frames.push({ start, end: probs.length })
  return frames
    .filter((r) => r.end - r.start >= MIN_SPEECH)
    .map((r) => ({
      start: Math.max(0, r.start * FRAME - PAD),
      end: Math.min(length, r.end * FRAME + PAD),
    }))
    .reduce<Span[]>((out, r) => {
      const last = out.at(-1)
      if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
      else out.push(r)
      return out
    }, [])
}

/**
 * Regions grouped into windows of at most 30 s, never across a gap longer than 1.5 s; a
 * longer region is cut at its quietest frame between 20 and 30 s into the window.
 */
export function speechWindows(regions: readonly Span[], probs: Float32Array): Span[] {
  const pieces: Span[] = []
  for (const region of regions) {
    let start = region.start
    while (region.end - start > WINDOW_SAMPLES) {
      let cut = start + WINDOW_SAMPLES
      let lowest = Infinity
      const from = Math.ceil((start + (WINDOW_SAMPLES * 2) / 3) / FRAME)
      for (let f = from; (f + 1) * FRAME <= start + WINDOW_SAMPLES; f++)
        if (probs[f]! < lowest) [lowest, cut] = [probs[f]!, f * FRAME]
      pieces.push({ start, end: cut })
      start = cut
    }
    pieces.push({ start, end: region.end })
  }
  const windows: Span[] = []
  for (const piece of pieces) {
    const last = windows.at(-1)
    if (last && piece.end - last.start <= WINDOW_SAMPLES && piece.start - last.end <= MAX_GAP)
      last.end = piece.end
    else windows.push({ ...piece })
  }
  return windows
}
