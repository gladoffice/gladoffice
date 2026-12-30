// SPDX-License-Identifier: Apache-2.0
// Word times from the alignment heads' cross-attention (whisper/timing.py, find_alignment and
// add_word_timestamps; docs/spec/stt.md, 2): each head's attention over the window, softmaxed,
// standardised across tokens, median-filtered along time, averaged, then aligned by DTW.
import type { Tokenizer } from './tokenizer'

/** encoder frames per second: 20 ms each */
const FRAMES_PER_SECOND = 50
const MEDIAN_WIDTH = 7
const PREPENDED = `"'“¿([{-`
const APPENDED = `"'.。,，!！?？:：”)]}、`
const SENTENCE_ENDS = '.。!！?？'

interface TimedWord {
  text: string
  tokens: number[]
  /** seconds from the window's start */
  start: number
  end: number
  p: number
}

/** the DTW path through a cost matrix [rows, cols]: the row and column of each step */
export function dtw(cost: Float64Array, rows: number, cols: number): { r: number[]; c: number[] } {
  const total = new Float64Array((rows + 1) * (cols + 1)).fill(Infinity)
  const trace = new Int8Array((rows + 1) * (cols + 1)).fill(-1)
  const at = (i: number, j: number) => i * (cols + 1) + j
  total[0] = 0
  for (let j = 1; j <= cols; j++)
    for (let i = 1; i <= rows; i++) {
      const c0 = total[at(i - 1, j - 1)]!
      const c1 = total[at(i - 1, j)]!
      const c2 = total[at(i, j - 1)]!
      const [c, t] = c0 < c1 && c0 < c2 ? [c0, 0] : c1 < c0 && c1 < c2 ? [c1, 1] : [c2, 2]
      total[at(i, j)] = cost[(i - 1) * cols + (j - 1)]! + c
      trace[at(i, j)] = t
    }
  for (let j = 0; j <= cols; j++) trace[at(0, j)] = 2
  for (let i = 0; i <= rows; i++) trace[at(i, 0)] = 1
  const r: number[] = []
  const c: number[] = []
  let [i, j] = [rows, cols]
  while (i > 0 || j > 0) {
    r.push(i - 1)
    c.push(j - 1)
    const t = trace[at(i, j)]
    if (t === 0) [i, j] = [i - 1, j - 1]
    else if (t === 1) i--
    else j--
  }
  return { r: r.reverse(), c: c.reverse() }
}

function medianFilter(row: Float64Array, width: number): Float64Array {
  const half = width >> 1
  if (row.length <= half) return row
  const n = row.length
  // reflect padding, as torch's F.pad(mode='reflect')
  const at = (i: number) => row[i < 0 ? -i : i >= n ? 2 * n - 2 - i : i]!
  const out = new Float64Array(n)
  const box = new Float64Array(width)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < width; k++) box[k] = at(i - half + k)
    box.sort()
    out[i] = box[half]!
  }
  return out
}

/**
 * The text-to-time matrix for the window's text tokens: `alignment` is the decoder's
 * [heads, tokens, 1500] attention logits for <|sot|> <|lang|> <|task|> <|notimestamps|>
 * text… <|eot|>; only the first `frames` (encoder frames holding audio) count.
 */
export function alignmentMatrix(
  alignment: Float32Array,
  heads: number,
  tokens: number,
  frames: number,
): Float64Array {
  const width = 1500
  const matrix = new Float64Array(tokens * frames)
  const w = new Float64Array(tokens * frames)
  for (let h = 0; h < heads; h++) {
    for (let t = 0; t < tokens; t++) {
      const base = (h * tokens + t) * width
      let max = -Infinity
      for (let f = 0; f < frames; f++) max = Math.max(max, alignment[base + f]!)
      let sum = 0
      for (let f = 0; f < frames; f++)
        sum += w[t * frames + f] = Math.exp(alignment[base + f]! - max)
      for (let f = 0; f < frames; f++) w[t * frames + f]! /= sum
    }
    for (let f = 0; f < frames; f++) {
      let mean = 0
      for (let t = 0; t < tokens; t++) mean += w[t * frames + f]!
      mean /= tokens
      let variance = 0
      for (let t = 0; t < tokens; t++) variance += (w[t * frames + f]! - mean) ** 2
      const std = Math.sqrt(variance / tokens) || 1
      for (let t = 0; t < tokens; t++) w[t * frames + f] = (w[t * frames + f]! - mean) / std
    }
    for (let t = 0; t < tokens; t++) {
      const row = medianFilter(w.subarray(t * frames, (t + 1) * frames), MEDIAN_WIDTH)
      for (let f = 0; f < frames; f++) matrix[t * frames + f]! += row[f]! / heads
    }
  }
  return matrix
}

/** punctuation joined to the word it belongs to (whisper's merge_punctuations) */
function mergePunctuation(words: TimedWord[]): TimedWord[] {
  for (let i = words.length - 2, j = words.length - 1; i >= 0; i--) {
    const [prev, next] = [words[i]!, words[j]!]
    if (prev.text.startsWith(' ') && PREPENDED.includes(prev.text.trim()) && prev.text.trim()) {
      next.text = prev.text + next.text
      next.tokens = [...prev.tokens, ...next.tokens]
      prev.text = ''
      prev.tokens = []
    } else j = i
  }
  for (let i = 0, j = 1; j < words.length; j++) {
    const [prev, next] = [words[i]!, words[j]!]
    if (!prev.text.endsWith(' ') && next.text && APPENDED.includes(next.text)) {
      prev.text += next.text
      prev.tokens = [...prev.tokens, ...next.tokens]
      next.text = ''
      next.tokens = []
    } else i = j
  }
  return words.filter((w) => w.text)
}

/**
 * The window's words with times: `textTokens` the window's text tokens in order, `probs` each
 * one's probability while decoding, `matrix` from `alignmentMatrix`.
 */
export function wordTimes(
  matrix: Float64Array,
  frames: number,
  textTokens: readonly number[],
  probs: readonly number[],
  tok: Tokenizer,
  language: string,
): TimedWord[] {
  if (!textTokens.length) return []
  // find_alignment keeps <|notimestamps|>'s row and drops <|eot|>'s, so row k is the token
  // before text token k: where a word's first row jumps is where the word starts
  const rows = textTokens.length + 1
  const skip = 3
  const cost = new Float64Array(rows * frames)
  for (let i = 0; i < rows * frames; i++) cost[i] = -matrix[skip * frames + i]!
  const { r, c } = dtw(cost, rows, frames)
  const jumps: number[] = []
  r.forEach((row, k) => {
    if (k === 0 || row !== r[k - 1]) jumps.push(c[k]! / FRAMES_PER_SECOND)
  })
  const { words, tokens } = tok.splitWords([...textTokens, tok.specials.eot], language)
  const out: TimedWord[] = []
  let at = 0
  for (let w = 0; w < words.length - 1; w++) {
    const count = tokens[w]!.length
    const ps = probs.slice(at, at + count)
    out.push({
      text: words[w]!,
      tokens: tokens[w]!,
      start: jumps[at] ?? 0,
      end: jumps[at + count] ?? jumps.at(-1) ?? 0,
      p: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0,
    })
    at += count
  }
  return mergePunctuation(clampLong(out))
}

/** a sentence mark that DTW stretched over a pause keeps at most twice the median length */
function clampLong(words: TimedWord[]): TimedWord[] {
  const lengths = words
    .map((w) => w.end - w.start)
    .filter((d) => d > 0)
    .sort((a, b) => a - b)
  if (!lengths.length) return words
  const median = Math.min(0.7, lengths[lengths.length >> 1]!)
  const max = median * 2
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!
    if (word.end - word.start <= max) continue
    if (SENTENCE_ENDS.includes(word.text.trim()) && word.text.trim()) word.end = word.start + max
    else if (SENTENCE_ENDS.includes(words[i - 1]!.text.trim()) && words[i - 1]!.text.trim())
      word.start = word.end - max
  }
  return words
}
