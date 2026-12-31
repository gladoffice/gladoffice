// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 12: the robot voice, with its own small pronunciation data.
import { describe, expect, it } from 'vitest'
import type { SpeechChunk } from '../src/api'
import type { PhonemeWord } from '../src/g2p/types'
import { nodeSpeech } from '../src/node'
import { speakRobot } from '../src/robot'
import { EN_CONSONANTS, EN_VOWELS, ZH_FINALS, ZH_INITIALS } from '../src/robot/sounds'
import { speakWords } from '../src/robot/words'
import { collect } from '../src/synth'
import { SAMPLE_RATE } from '../src/timing'

const word = (phonemes: string): PhonemeWord => ({
  text: phonemes,
  start: 0,
  end: phonemes.length,
  phonemes,
  join: '',
})
const rms = (audio: Float32Array) =>
  Math.sqrt(audio.reduce((sum, x) => sum + x * x, 0) / Math.max(1, audio.length))
/** where each sound of one spoken word starts, samples; the first is the quiet before it */
function starts(lengths: number[]): number[] {
  let at = 0
  return lengths.map((n) => (at += n) - n)
}
/** the share of a stretch's energy at `hz` and near it (Goertzel, five bins) */
function energy(audio: Float32Array, hz: number): number {
  let sum = 0
  for (const f of [hz - 200, hz - 100, hz, hz + 100, hz + 200]) {
    const w = (2 * Math.PI * f) / SAMPLE_RATE
    let [re, im] = [0, 0]
    audio.forEach((x, i) => {
      re += x * Math.cos(w * i)
      im += x * Math.sin(w * i)
    })
    sum += re * re + im * im
  }
  return sum
}
const speak = (text: string, speed?: number) => collect(speakRobot({ text, voice: 'robot', speed }))

describe('robot voice', () => {
  it('every English phoneme sounds', () => {
    for (const letter of Object.keys(EN_CONSONANTS)) {
      // l and r after a vowel are named with a dash
      const after = letter.startsWith('-')
      const { audio, lengths } = speakWords([word(after ? `ˈɑ${letter[1]}` : `ˈ${letter}ɑ`)])
      const index = after ? 2 : 1
      const at = starts(lengths)[index]!
      // a stop is shut while it lasts: it is heard when it opens
      const heard = audio.subarray(at, at + lengths[index]! + 0.03 * SAMPLE_RATE)
      expect(rms(heard), letter).toBeGreaterThan(0.003)
      expect(audio.every(Number.isFinite), letter).toBe(true)
    }
    for (const letter of Object.keys(EN_VOWELS)) {
      const { audio, lengths } = speakWords([word(`bˈ${letter}d`)])
      const at = starts(lengths)[2]!
      expect(rms(audio.subarray(at, at + lengths[2]!)), letter).toBeGreaterThan(0.03)
    }
  })

  it('every Chinese initial, final and tone sounds', () => {
    for (const initial of Object.keys(ZH_INITIALS)) {
      const { audio, lengths } = speakWords([word(`${initial}ㄚ1`)])
      const at = starts(lengths)[1]!
      const heard = audio.subarray(at, at + lengths[1]! + 0.03 * SAMPLE_RATE)
      expect(rms(heard), initial).toBeGreaterThan(0.003)
    }
    for (const final of Object.keys(ZH_FINALS))
      for (const tone of [1, 2, 3, 4, 5]) {
        const { audio } = speakWords([word(`${final}${tone}`)])
        expect(rms(audio), final + tone).toBeGreaterThan(0.01)
        expect(audio.every(Number.isFinite), final + tone).toBe(true)
      }
  })

  it('k before "ee" bursts lower than t', () => {
    const burst = (letter: string) => {
      const { audio, lengths } = speakWords([word(`ˈ${letter}i`)])
      const at = starts(lengths)[2]!
      // the breath that follows is much alike in both
      const heard = audio.subarray(at, at + 0.01 * SAMPLE_RATE)
      return energy(heard, 2900) / energy(heard, 5600)
    }
    expect(burst('k')).toBeGreaterThan(5 * burst('t'))
  })

  it('a symbol without a sound is passed over, and a word without a vowel is spoken', () => {
    expect(rms(speakWords([word('☃ˈɑ❓')]).audio)).toBeGreaterThan(0.01)
    expect(rms(speakWords([word('ʃ')]).audio)).toBeGreaterThan(0.01)
    expect(rms(speakWords([word('☃')]).audio)).toBe(0)
  })

  it('word times come from the lengths of its own sounds', async () => {
    const { words, duration } = await speak('Good morning. The report is on page twenty-four.')
    expect(words.map((w) => w.text).join(' ')).toBe(
      'Good morning. The report is on page twenty-four.',
    )
    words.forEach((w, i) => {
      expect(w.t1).toBeGreaterThan(w.t0)
      expect(w.t0).toBeGreaterThanOrEqual(words[i - 1]?.t1 ?? 0)
    })
    expect(words.at(-1)!.t1).toBeLessThan(duration)
  })

  it('the same text sounds the same, and the speed sets its length', async () => {
    const text = '早上好，我们九点半开会。'
    const [once, again, fast] = [await speak(text), await speak(text), await speak(text, 2)]
    expect(again.audio).toEqual(once.audio)
    const spoken = (r: typeof once) => r.words.at(-1)!.t1 - r.words[0]!.t0
    expect(spoken(fast) / spoken(once)).toBeCloseTo(0.5, 1)
  })

  it('reads English inside Chinese and Chinese inside English', async () => {
    const chunks: SpeechChunk[] = []
    for await (const chunk of speakRobot({ text: '我用 GladOffice 写字。 Say 你好 now.' }))
      chunks.push(chunk)
    const texts = chunks.flatMap((c) => c.words.map((w) => w.text.trim())).join('')
    for (const part of ['GladOffice', '写字', '你好', 'now']) expect(texts).toContain(part)
  })

  it('every character of a Traditional Chinese text is spoken', async () => {
    const text = '請把窗戶關上，歡迎來到臺灣。鬧鐘響了，飯在桌上。讀完這頁應該考試嗎？'
    const { words } = await speak(text)
    const spoken = words.map((w) => w.text).join('')
    for (const char of text.match(/\p{Script=Han}/gu)!) expect(spoken).toContain(char)
  })

  it('the breath after p, t and k follows the burst without a hole', () => {
    for (const letter of ['ㄆㄚ1', 'ㄊㄚ1', 'ㄎㄚ1', 'pˈi', 'tˈi', 'kˈi']) {
      const { audio, lengths } = speakWords([word(letter)])
      const at = starts(lengths)[2]!
      const step = 0.005 * SAMPLE_RATE
      for (let i = 0; i < 7; i++)
        expect(rms(audio.subarray(at + i * step, at + (i + 1) * step)), letter).toBeGreaterThan(
          0.01,
        )
    }
  })

  it('a text with nothing to read is refused', async () => {
    const speech = nodeSpeech('/no/such/folder')
    await expect(speech.speakAll({ text: 'Привет.', voice: 'robot' })).rejects.toThrow('nothing')
  })

  it('speaks in Node without any speech files', async () => {
    const speech = nodeSpeech('/no/such/folder')
    const result = await speech.speakAll({ text: 'Hello there.', voice: 'robot' })
    expect(new TextDecoder().decode(result.wav.subarray(0, 4))).toBe('RIFF')
    expect(rms(result.audio)).toBeGreaterThan(0.02)
  })

  it('an aborted signal stops it between two sentences', async () => {
    const abort = new AbortController()
    const stream = speakRobot({ text: 'One. Two.', voice: 'robot' }, abort.signal)
    await stream.next()
    abort.abort()
    await expect(stream.next()).rejects.toThrow()
  })
})
