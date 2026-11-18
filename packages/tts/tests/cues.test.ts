// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 5: captions from word times.
import { describe, expect, it } from 'vitest'
import { wordsToCues } from '../src/cues'
import type { WordTime } from '../src/timing'

/** each word half a second, one after the other */
function timed(text: string): WordTime[] {
  return [...text.matchAll(/[\p{L}\p{N}']+/gu)].map((m, i) => ({
    t0: i * 0.5,
    t1: i * 0.5 + 0.4,
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }))
}

describe('captions from word times', () => {
  it('groups words into cues at sentence ends and keeps the marks', () => {
    const text = 'Hello there. How are you?'
    const cues = wordsToCues(text, timed(text), 'en', 1000)
    expect(cues.map((c) => c.text)).toEqual(['Hello there.', 'How are you?'])
    expect(cues[0]).toMatchObject({ start: 1000, end: 1900 })
    expect(cues[0]!.words).toEqual([
      { t0: 1000, t1: 1400, text: 'Hello' },
      { t0: 1500, t1: 1900, text: 'there' },
    ])
  })

  it('keeps a cue under the length, cutting at a clause mark first', () => {
    const text = 'One two three four, five six seven eight nine ten eleven twelve.'
    const cues = wordsToCues(text, timed(text), 'en')
    expect(cues[0]!.text).toBe('One two three four,')
    for (const cue of cues) expect(cue.text.length).toBeLessThanOrEqual(42)
    expect(cues.flatMap((c) => c.words).length).toBe(12)
    // Chinese: at most 20 characters
    const zh = '今天天气很好我们一起去公园散步然后回家吃饭再看一会儿书。'
    const words = [...zh.matchAll(/\p{Script=Han}{2}/gu)].map((m, i) => ({
      t0: i * 0.3, t1: i * 0.3 + 0.3, text: m[0], start: m.index, end: m.index + 2,
    }))
    for (const cue of wordsToCues(zh, words, 'zh')) expect([...cue.text].length).toBeLessThanOrEqual(20)
  })

  it('makes every cue at least 200 ms', () => {
    const text = 'Hi. Yo.'
    const words = timed(text).map((w) => ({ ...w, t1: w.t0 + 0.05 }))
    for (const cue of wordsToCues(text, words, 'en')) expect(cue.end - cue.start).toBeGreaterThanOrEqual(200)
  })
})
