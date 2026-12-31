// SPDX-License-Identifier: Apache-2.0
/**
 * Word times from the model's per-token durations (docs/spec/tts.md, 2): the model says how
 * many frames (600 samples at 24 kHz, 25 ms) each token of its input lasts, pads included,
 * and its audio is exactly that long. A word starts at the first frame of its first token
 * and ends at the last frame of its last, so its times are exact to one frame. Marks,
 * spaces and the joins between words belong to no word's time; a mark's text joins the word
 * before it (an opening mark the word after), so captions show it.
 */
import type { WordTime } from './api'
import type { WordTokens } from './tokenize'

/** the model's output rate */
export const SAMPLE_RATE = 24_000
/** samples a duration unit lasts */
export const FRAME_SAMPLES = 600

/** marks that open: their text joins the next word */
const OPENING = /^[([{“‘"'«（《「『【]+$/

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
  // whole samples from the result's start, divided once: a time never passes the audio's end
  // (the samples so far over the rate) by a rounding
  const before = Math.round(offset * SAMPLE_RATE)
  const at = (token: number) => {
    // rounded: the robot voice's sounds last parts of a frame
    const sample =
      Math.round((edge[Math.min(token, edge.length - 1)] ?? 0) * FRAME_SAMPLES) - trimmed
    return (before + Math.min(Math.max(sample, 0), length)) / SAMPLE_RATE
  }
  const out: WordTime[] = []
  let opening = ''
  for (const { word, first, end } of spans) {
    if (word.punct) {
      const last = out.at(-1)
      if (OPENING.test(word.text) || !last) opening += word.text
      else last.text += word.text
    } else if (end > first) {
      out.push({ t0: at(first), t1: at(end), text: opening + word.text })
      opening = ''
    }
  }
  return out
}
