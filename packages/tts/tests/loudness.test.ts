// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { loudness } from '@gladoffice/audio-core/effects'
import { truePeak } from '@gladoffice/audio-core/true-peak'
import { speechGain } from '../src/loudness'
import { SAMPLE_RATE } from '../src/timing'

function tone(seconds: number, amplitude: number, rate = SAMPLE_RATE) {
  return Float32Array.from(
    { length: seconds * rate },
    (_, i) => amplitude * Math.sin((2 * Math.PI * 400 * i) / rate),
  )
}

it('a line is brought to -16 LUFS', () => {
  const rate = 48_000
  const audio = tone(2, 0.03, rate)
  const gain = speechGain(audio, rate)
  const out = audio.map((s) => s * gain)
  expect(loudness([out, out], rate)).toBeCloseTo(-16, 2)
  expect(loudness([out], rate)).toBeCloseTo(-19, 1)
})

it('a peaky line gets less gain so its true peak stays at most -1 dBTP', () => {
  const audio = tone(2, 0.02)
  // A brief high tone with its crests between samples.
  for (let i = 0; i < 48; i++) audio[SAMPLE_RATE + i] = 0.6 * Math.sin(((i + 0.5) * Math.PI) / 2)
  const gain = speechGain(audio)
  const out = audio.map((s) => s * gain)
  const peakDb = 20 * Math.log10(truePeak([out]))
  expect(peakDb).toBeLessThanOrEqual(-1 + 1e-6)
  expect(peakDb).toBeCloseTo(-1, 5)
  expect(loudness([out, out], SAMPLE_RATE)).toBeLessThan(-16)
})

it('a silent or too short line is left as it is', () => {
  expect(speechGain(new Float32Array(SAMPLE_RATE))).toBe(1)
  expect(speechGain(tone(0.4, 0.9).subarray(1))).toBe(1)
})

it('lines of different length and level agree within 0.1 LU', () => {
  const levels = [tone(1, 0.05), tone(3, 0.7)].map((audio) => {
    const gain = speechGain(audio)
    const out = audio.map((s) => s * gain)
    return loudness([out, out], SAMPLE_RATE)
  })
  expect(Math.abs(levels[0]! - levels[1]!)).toBeLessThanOrEqual(0.1)
})
