// SPDX-License-Identifier: Apache-2.0
/**
 * Word times from the model's per-token durations (docs/spec/tts.md, 2): the model says how
 * many frames (600 samples at 24 kHz, 25 ms) each token of its input lasts, pads included,
 * and its audio is exactly that long. A word starts at the first frame of its first token
 * and ends at the last frame of its last, so its times are exact to one frame. Marks,
 * spaces and the joins between words belong to no word.
 */
import type { WordTokens } from './tokenize'

/** the model's output rate */
export const SAMPLE_RATE = 24_000
/** samples a duration unit lasts */
export const FRAME_SAMPLES = 600

/** a spoken word's time in the result, seconds, its text as the user wrote it and where that
 * text is in the input (UTF-16 offsets), so captions can show the marks between words */
export interface WordTime {
  t0: number
  t1: number
  text: string
  start: number
  end: number
}

/**
 * The times of the words of one chunk. `trimmed` samples were cut from the chunk's start and
 * `length` samples kept; `offset` is where the chunk starts in the whole result, seconds.
 * Times stay inside the kept audio.
 */
export function wordTimes(
  spans: readonly WordTokens[],
  durations: ArrayLike<number | bigint>,
  { trimmed = 0, length = Infinity, offset = 0 } = {},
): WordTime[] {
  // frame edges: edge[i] is where token i starts
  const edge = [0]
  for (let i = 0; i < durations.length; i++) edge.push(edge[i]! + Number(durations[i]))
  const at = (token: number) => {
    const sample = (edge[Math.min(token, edge.length - 1)] ?? 0) * FRAME_SAMPLES - trimmed
    return offset + Math.min(Math.max(sample, 0), length) / SAMPLE_RATE
  }
  return spans
    .filter((s) => s.end > s.first && !s.word.punct)
    .map(({ word, first, end }) => ({
      t0: at(first),
      t1: at(end),
      text: word.text,
      start: word.start,
      end: word.end,
    }))
}
