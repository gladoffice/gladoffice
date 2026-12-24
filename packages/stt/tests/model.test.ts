// SPDX-License-Identifier: Apache-2.0
// The real models on synthetic speech from our own TTS (fixtures-free: the speech engine makes
// it); runs only when both packages' files/ hold their models.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { toSpeechRate } from '../src/audio'
import { nodeTranscriber } from '../src/node'

const files = fileURLToPath(new URL('../files/base/encoder.onnx.gz', import.meta.url))
const speech = fileURLToPath(new URL('../../tts/files/model.onnx', import.meta.url))
const ready = existsSync(files) && existsSync(speech)

async function say(text: string, lang: 'en' | 'zh') {
  const { nodeSpeech } = await import('@gladoffice/tts/node')
  const result = await nodeSpeech().speakAll({ text, lang })
  return { audio: toSpeechRate([result.audio], result.sampleRate), words: result.words }
}

describe.skipIf(!ready)('model', () => {
  const stt = nodeTranscriber()

  it('transcribes English speech', async () => {
    const { audio, words } = await say('The quick brown fox jumps over the lazy dog.', 'en')
    const padded = new Float32Array(audio.length + 16000)
    padded.set(audio, 8000)
    const result = await stt.transcribe({ audio: padded })
    expect(result.language).toBe('en')
    const text = result.segments.map((s) => s.text).join(' ')
    expect(text).toMatch(/quick brown fox jumps over the lazy dog/i)
    // Whisper's DTW starts words about 130 ms early on this voice (tools/stt/model/README.md,
    // Measured); the bound catches a lost row or frame, which moves them by a word
    const heard = result.segments.flatMap((s) => s.words)
    const errors = words
      .map((w, i) => (heard[i] ? Math.abs(heard[i].t0 - (w.t0 * 1000 + 500)) : Infinity))
      .sort((a, b) => a - b)
    expect(errors[errors.length >> 1]).toBeLessThan(200)
  }, 120_000)

  it('transcribes Chinese speech in simplified characters', async () => {
    const { audio } = await say('今天天气很好，我们去公园散步吧。', 'zh')
    const result = await stt.transcribe({ audio })
    expect(result.language).toBe('zh')
    const text = result.segments.map((s) => s.text).join('')
    expect(text).toContain('天气很好')
    expect(text).not.toMatch(/[氣們園]/)
  }, 120_000)

  it('finds no words in silence', async () => {
    const result = await stt.transcribe({ audio: new Float32Array(16000 * 5) })
    expect(result.segments).toEqual([])
  }, 60_000)
})
