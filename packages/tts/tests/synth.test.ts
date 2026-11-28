// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2 and 10: streaming synthesis with Cancel, on a fake model.
import { describe, expect, it, vi } from 'vitest'
import { loudness } from '@gladoffice/audio-core/effects'
import { readWav } from '@gladoffice/audio-core/wav'
import type { PhonemeWord } from '../src/g2p/types'
import type { SpeechChunk } from '../src/api'
import { level, readVoice, synthesize, styleFor, type SpeechModel } from '../src/synth'
import { speakWhole, synthesizeAll } from '../src/whole'
import { FRAME_SAMPLES, SAMPLE_RATE } from '../src/timing'

function words(text: string): PhonemeWord[] {
  return [...text.matchAll(/[a-z]+|[.,!?]/g)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
    phonemes: m[0],
    join: /[a-z]/.test(m[0]) ? ' ' : '',
    ...(/[a-z]/.test(m[0]) ? {} : { punct: true }),
  }))
}

/** a fake model: two frames a token, half a second of silence at either end, sound between */
function fake(): SpeechModel & { calls: number[][] } {
  const calls: number[][] = []
  return {
    calls,
    async run(ids) {
      calls.push([...ids])
      const durations = ids.map((_, i) => (i === 0 || i === ids.length - 1 ? 20 : 2))
      const audio = new Float32Array(durations.reduce((n, d) => n + d, 0) * FRAME_SAMPLES)
      for (let i = 20 * FRAME_SAMPLES; i < audio.length - 20 * FRAME_SAMPLES; i++)
        audio[i] = 0.05 * Math.cos((2 * Math.PI * 400 * i) / SAMPLE_RATE)
      return { audio, durations }
    },
  }
}

const voice = new Float32Array(510 * 256).map((_, i) => Math.floor(i / 256))

describe('synth', () => {
  it('streams chunk after chunk', async () => {
    const model = fake()
    const stream = synthesize(model, words('one two. three.'), voice)
    const first = await stream.next()
    // the first sentence is ready before the second is read
    expect(model.calls).toHaveLength(1)
    expect(first.done).toBe(false)
    const chunk = first.value as SpeechChunk
    // trimmed to 150 ms of silence at either end
    const tokens = model.calls[0]!.length - 2
    expect(chunk.audio.length).toBe(Math.round(0.15 * SAMPLE_RATE) * 2 + tokens * 2 * FRAME_SAMPLES)
    // word times moved with the trim: "one" starts 150 ms in
    expect(chunk.words.map((w) => w.text)).toEqual(['one', 'two.'])
    expect(chunk.words[0]!.t0).toBeCloseTo(0.15, 6)
    const second = (await stream.next()).value as SpeechChunk
    expect(second.start).toBeCloseTo(chunk.audio.length / SAMPLE_RATE, 9)
    expect(second.words[0]!.t0).toBeCloseTo(second.start + 0.15, 6)
    expect((await stream.next()).done).toBe(true)
    // each chunk's style is the voice's row for its token count
    expect(styleFor(voice, model.calls[0]!.length - 2)[0]).toBe(model.calls[0]!.length - 2)
  })

  it('a chunk is levelled by the loudness of its sound, silence kept at the ends excluded', async () => {
    const stream = synthesize(fake(), words('hello world.'), voice)
    const { audio } = (await stream.next()).value as SpeechChunk
    const padding = 0.15 * SAMPLE_RATE
    const sound = audio.subarray(padding, -padding)
    expect(loudness([sound, sound], SAMPLE_RATE)).toBeCloseTo(-16, 2)
    expect(loudness([audio, audio], SAMPLE_RATE)).toBeLessThan(-16.1)
  })

  it('the joined line is normalised as a whole', async () => {
    const stream = synthesize(fake(), words('hello world. hello again.'), voice)
    const { audio, wav, sampleRate } = await speakWhole(stream)
    expect(loudness([audio, audio], sampleRate)).toBeCloseTo(-16, 2)
    const mono = readWav(wav).channels[0]!
    expect(loudness([mono, mono], sampleRate)).toBeCloseTo(-16, 2)
  })

  it('stops at once on Cancel', async () => {
    let finish = () => {}
    const slow: SpeechModel = {
      run: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<SpeechModel['run']>>>((resolve) => {
            finish = () => resolve({ audio: new Float32Array(10), durations: [] })
          }),
      ),
    }
    const abort = new AbortController()
    const result = synthesizeAll(slow, words('one. two.'), voice, { signal: abort.signal })
    await vi.waitFor(() => expect(slow.run).toHaveBeenCalledOnce())
    abort.abort()
    // rejected while the model is still busy, and nothing more is read
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    finish()
    await new Promise((r) => setTimeout(r, 0))
    expect(slow.run).toHaveBeenCalledOnce()
    // an aborted signal reads nothing
    await expect(
      synthesizeAll(fake(), words('one.'), voice, { signal: abort.signal }),
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
  })

  it('writes 16-bit WAV at 24 kHz through the audio WAV writer, and reads voice files', async () => {
    const {
      audio,
      wav: file,
      words: times,
    } = await synthesizeAll(fake(), words('one two. three.'), voice)
    expect(times.map((t) => t.text)).toEqual(['one', 'two.', 'three.'])
    const wav = readWav(file)
    expect(wav.sampleRate).toBe(SAMPLE_RATE)
    expect(wav.channels[0]).toHaveLength(audio.length)
    const bytes = new Uint8Array(new Float32Array([1, 2, ...new Array(254).fill(0)]).buffer)
    expect([...readVoice(bytes).slice(0, 2)]).toEqual([1, 2])
    expect(() => readVoice(new Uint8Array(10))).toThrow()
    // silence only: nothing left
    expect(level(new Float32Array(100)).audio).toHaveLength(0)
  })
})
