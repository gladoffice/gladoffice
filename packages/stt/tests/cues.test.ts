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

  it('Thai cues are cut between words, never inside one', () => {
    // "today the weather is very good", in pieces as Whisper gives them
    const pieces = ['วัน', 'นี้', 'อา', 'กาศ', 'ดี', 'มา', 'ก']
    const words = Array.from({ length: 6 }, () => pieces)
      .flat()
      .map((text, i) => word(text, i * 200, i * 200 + 200))
    const transcript = { language: 'th', duration: 9000, segments: [] as Transcript['segments'] }
    const text = words.map((w) => w.text).join('')
    transcript.segments.push({ start: 0, end: 8400, text, words })
    const cues = transcriptCues(transcript)
    expect(cues.length).toBeGreaterThan(2)
    expect(cues.map((c) => c.text).join('')).toBe(text)
    const said = new Set(['วัน', 'นี้', 'วันนี้', 'อากาศ', 'ดี', 'มาก', 'ดีมาก'])
    for (const w of cues.flatMap((c) => c.words)) expect(said, w.text).toContain(w.text)
    // a joined word lasts from its first piece to its last
    const weather = cues[0]!.words.find((w) => w.text === 'อากาศ')
    expect(weather).toEqual({ t0: 400, t1: 800, text: 'อากาศ' })
  })

  it('Chinese follows the UI script', () => {
    expect(toScript('今天天氣很好,我們去公園', false)).toBe('今天天气很好，我们去公园')
    expect(toScript('今天天气很好,我们去公园', true)).toBe('今天天氣很好，我們去公園')
    expect(toScript('Hello, world', false)).toBe('Hello, world')
  })
})
