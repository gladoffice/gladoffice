// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2: the real model end to end in Node (onnxruntime-web's WebAssembly build).
// Skipped when packages/tts/files/ holds no model (the files come from the `tts` pack).
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loudness } from '@gladoffice/audio-core/effects'
import { truePeak } from '@gladoffice/audio-core/true-peak'
import type { SpeechResult } from '../src/api'
import type { PhonemeWord } from '../src/g2p/types'
import { MODEL_FILE, ortModel, voiceFile } from '../src/model'
import { nodeSpeech } from '../src/node'
import { readVoice } from '../src/synth'
import { synthesizeAll } from '../src/whole'
import { FRAME_SAMPLES } from '../src/timing'
import { tokenize } from '../src/tokenize'

const files = new URL('../files/', import.meta.url)
const present = existsSync(new URL(MODEL_FILE, files))

/** "Hello world." in Kokoro's American English phonemes, as misaki writes it */
const hello: PhonemeWord[] = [
  { text: 'Hello', start: 0, end: 5, phonemes: 'həlˈO', join: ' ' },
  { text: 'world', start: 6, end: 11, phonemes: 'wˈɜɹld', join: '' },
  { text: '.', start: 11, end: 12, phonemes: '.', join: '', punct: true },
]

function expectSpeechLevel({ audio, sampleRate }: SpeechResult) {
  const lufs = loudness([audio, audio], sampleRate)
  const peakDb = 20 * Math.log10(truePeak([audio]))
  expect(peakDb).toBeLessThanOrEqual(-1 + 1e-6)
  expect(lufs).toBeLessThanOrEqual(-15.9)
  if (lufs < -16.1) expect(peakDb).toBeCloseTo(-1, 4)
}

describe.skipIf(!present)('the real model', () => {
  it('reads phonemes as audio as long as its token durations say', async () => {
    const ort = await import('onnxruntime-web')
    const session = await ort.InferenceSession.create(readFileSync(new URL(MODEL_FILE, files)))
    const model = ortModel(ort, session)
    const voice = readVoice(readFileSync(new URL(voiceFile('af_maple'), files)))
    const ids = tokenize('həlˈO wˈɜɹld.')
    const { audio, durations } = await model.run(ids, voice.subarray(256 * 13, 256 * 14), 1)
    expect(durations).toHaveLength(ids.length)
    const frames = Array.from(durations, Number).reduce((a, b) => a + b, 0)
    expect(Math.abs(audio.length - frames * FRAME_SAMPLES)).toBeLessThanOrEqual(FRAME_SAMPLES)

    const result = await synthesizeAll(model, hello, voice)
    expect(result.words.map((w) => w.text)).toEqual(['Hello', 'world.'])
    expect(result.duration).toBeGreaterThan(0.5)
    expect(result.words[0]!.t0).toBeLessThan(result.words[1]!.t0)
    expect(result.words[1]!.t1).toBeLessThanOrEqual(result.duration)
    expectSpeechLevel(result)
  })

  it.skipIf(
    !existsSync(new URL('zh/dict.txt', files)) || !existsSync(new URL('en/lexicon.txt', files)),
  )('speaks Chinese and English text end to end with word times', async () => {
    const engine = nodeSpeech()
    const zh = await engine.speakAll({
      text: '今天天气很好。我们用GladOffice写报告。',
      voice: 'zf_044',
    })
    expect(zh.duration).toBeGreaterThan(1.5)
    expect(zh.words.map((w) => w.text).join('')).toContain('GladOffice')
    expect(zh.words.at(-1)!.t1).toBeLessThanOrEqual(zh.duration)
    const en = await engine.speakAll({ text: 'Hello there. It costs $3.', lang: 'en' })
    expectSpeechLevel(zh)
    expectSpeechLevel(en)
    expect(en.words.map((w) => w.text)).toContain('there.')
    for (let i = 1; i < en.words.length; i++)
      expect(en.words[i]!.t0).toBeGreaterThanOrEqual(en.words[i - 1]!.t0)
  })

  it('reports the Node files as ready', async () => {
    const state = await nodeSpeech().availability()
    expect(state.state).toBe('ready')
  })
})

it('a folder without the model is missing', async () => {
  expect(await nodeSpeech('/nonexistent/').availability()).toEqual({ state: 'missing' })
})
