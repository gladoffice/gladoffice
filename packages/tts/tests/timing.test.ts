// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2 and 10: word times from the model's token durations.
import { describe, expect, it } from 'vitest'
import type { PhonemeWord } from '../src/g2p/types'
import { tokenizeWords } from '../src/tokenize'
import { FRAME_SAMPLES, SAMPLE_RATE, wordTimes } from '../src/timing'

const w = (text: string, phonemes: string, punct = false): PhonemeWord => ({
  text,
  start: 0,
  end: text.length,
  phonemes,
  join: punct ? '' : ' ',
  ...(punct ? { punct } : {}),
})

// "Hi there." as ids [0, h, I, ' ', ð, ɛ, ɹ, ., 0]
const words = [w('Hi', 'hI'), { ...w('there', 'ðɛɹ'), join: '' as const }, w('.', '.', true)]
const { ids, spans } = tokenizeWords(words)
// frames per token, the pads' included
const durations = [10, 3, 4, 2, 3, 3, 5, 6, 12]
const frame = FRAME_SAMPLES / SAMPLE_RATE

describe('timing', () => {
  it('word times follow the token durations within one frame', () => {
    expect(ids).toHaveLength(durations.length)
    const times = wordTimes(spans, durations.map(BigInt))
    // the mark has no time of its own; its text joins the word before it
    expect(times.map((t) => t.text)).toEqual(['Hi', 'there.'])
    // Hi: tokens 1-2, frames 10 to 17; the space (token 3) belongs to neither word
    expect(times[0]!.t0).toBeCloseTo(10 * frame, 9)
    expect(times[0]!.t1).toBeCloseTo(17 * frame, 9)
    expect(times[1]!.t0).toBeCloseTo(19 * frame, 9)
    expect(times[1]!.t1).toBeCloseTo(30 * frame, 9)
  })

  it('word times move with the trimmed silence', () => {
    const trimmed = 6 * FRAME_SAMPLES + 120
    const times = wordTimes(spans, durations, { trimmed, offset: 2 })
    expect(times[0]!.t0).toBeCloseTo(2 + (10 * FRAME_SAMPLES - trimmed) / SAMPLE_RATE, 9)
    expect(times[1]!.t1).toBeCloseTo(2 + (30 * FRAME_SAMPLES - trimmed) / SAMPLE_RATE, 9)
    // a time never leaves the kept audio
    const cut = wordTimes(spans, durations, {
      trimmed: 12 * FRAME_SAMPLES,
      length: 10 * FRAME_SAMPLES,
    })
    expect(cut[0]!.t0).toBe(0)
    expect(cut[1]!.t1).toBeCloseTo(10 * frame, 9)
  })

  it("a word's end never passes the end of the audio before and with it", () => {
    // a chunk after 254 samples: 254 / 24000 + 18000 / 24000 rounds past 18254 / 24000
    const length = 30 * FRAME_SAMPLES
    const times = wordTimes(spans, durations, { length, offset: 254 / SAMPLE_RATE })
    expect(times[1]!.t1).toBeLessThanOrEqual((254 + length) / SAMPLE_RATE)
  })
})
