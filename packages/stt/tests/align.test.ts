// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { alignmentMatrix, dtw, wordTimes } from '../src/align'
import { tokenizer } from '../src/tokenizer'

const tok = tokenizer(
  [
    ...Array.from({ length: 256 }, (_, b) => Uint8Array.of(b)),
    ...[' one', ' two', '.'].map((w) => new TextEncoder().encode(w)),
  ],
  51865,
)

describe('align', () => {
  it('DTW follows the diagonal', () => {
    const n = 4
    const cost = Float64Array.from({ length: n * n }, (_, i) =>
      Math.floor(i / n) === i % n ? 0 : 1,
    )
    expect(dtw(cost, n, n)).toEqual({ r: [0, 1, 2, 3], c: [0, 1, 2, 3] })
  })

  it('word times from alignment weights', () => {
    const text = tok.encode(' one two.')
    expect(text).toEqual([256, 257, 258])
    // sot lang task notimestamps one two . eot: the row before a token attends to its audio
    // (the decoder predicts the next token there), 10 frames each
    const sequence = 4 + text.length + 1
    const frames = 50
    const heads = 2
    const alignment = new Float32Array(heads * sequence * 1500)
    for (let h = 0; h < heads; h++)
      for (let row = 0; row < sequence; row++) {
        const focus = Math.max(0, row - 3) * 10
        for (let f = 0; f < 1500; f++)
          alignment[(h * sequence + row) * 1500 + f] = f >= focus && f < focus + 10 ? 5 : 0
      }
    const matrix = alignmentMatrix(alignment, heads, sequence, frames)
    const words = wordTimes(matrix, frames, text, [0.9, 0.8, 0.7], tok, 'en')
    expect(words.map((w) => w.text)).toEqual([' one', ' two.'])
    expect(words.map((w) => [w.start, w.end])).toEqual([
      [0, 0.2],
      // a joined mark keeps its word's time, as in whisper's merge_punctuations
      [0.2, 0.4],
    ])
    expect(words[1]!.p).toBeCloseTo(0.8, 5)
  })
})
