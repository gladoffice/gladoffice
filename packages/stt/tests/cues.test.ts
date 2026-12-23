// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Transcript } from '../src/api'
import { transcriptCues, transcriptText } from '../src/cues'
import { toScript } from '../src/zh-script'

const word = (text: string, t0: number, t1: number) => ({ text, t0, t1, p: 1 })

describe('cues', () => {
  it('cues cut at pauses and sentence ends', () => {
    const transcript: Transcript = {
      language: 'en',
      duration: 10_000,
      segments: [
        {
          start: 0,
          end: 6000,
          text: 'Hello there. How are you',
          words: [
            word('Hello', 0, 400),
            word('there.', 400, 900),
            word('How', 1000, 1200),
            word('are', 1200, 1400),
            word('you', 3000, 3400),
          ],
        },
      ],
    }
    const cues = transcriptCues(transcript, 500)
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([
      [500, 1400, 'Hello there.'],
      [1500, 1900, 'How are'],
      [3500, 3900, 'you'],
    ])
    expect(cues[0]!.words[0]).toEqual({ t0: 500, t1: 900, text: 'Hello' })
    expect(transcriptText(transcript)).toBe('Hello there. How are you\n')
  })

  it('Thai, Lao, Burmese and Khmer words join without spaces', () => {
    const say = (language: string, words: string[]) =>
      transcriptCues({
        language,
        duration: 2000,
        segments: [
          {
            start: 0,
            end: 1000,
            text: words.join(''),
            words: words.map((w, i) => word(w, i * 200, i * 200 + 200)),
          },
        ],
      })[0]!.text
    expect(say('th', ['สวัส', 'ดี', 'ครับ'])).toBe('สวัสดีครับ')
    expect(say('lo', ['ສະບາຍ', 'ດີ'])).toBe('ສະບາຍດີ')
    expect(say('my', ['မင်္ဂလာ', 'ပါ'])).toBe('မင်္ဂလာပါ')
    expect(say('km', ['សួស្តី', 'បាទ'])).toBe('សួស្តីបាទ')
    // a space Whisper wrote between Thai phrases stays
    expect(say('th', ['สวัสดี', ' ครับ'])).toBe('สวัสดี ครับ')
  })

  it('Chinese follows the UI script', () => {
    expect(toScript('今天天氣很好,我們去公園', false)).toBe('今天天气很好，我们去公园')
    expect(toScript('今天天气很好,我们去公园', true)).toBe('今天天氣很好，我們去公園')
    expect(toScript('Hello, world', false)).toBe('Hello, world')
  })
})
