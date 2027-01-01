// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  SFX_FILE_RATE,
  SFX_IDS,
  isSfxId,
  laptopLoudness,
  loudness,
  renderSfx,
  sfxFromWav,
  sfxWav,
  SFX_CEILING,
  SFX_TARGET_LUFS,
} from '../src/sfx'
import { SFX } from '../src/sfx/list'
import { svf } from '../src/sfx/dsp'
import { encodeWav } from '../src/wav'
import { onsetsPerSecond } from '../scripts/sfx-models/score'
import { PRESET_NAMES, presetAuthor } from '../src/model'
import { claudeNameProblem } from '../../../tools/author-names.mjs'

const RATE = 44_100
/** level, DC and fades, the same rules for every sound */
function finished(id: string, x: Float32Array, rate: number, tolerance = 1e-6) {
  const top = peak(x)
  const level = loudness(x, rate)
  expect(top, id).toBeLessThanOrEqual(SFX_CEILING + tolerance)
  expect(db(top), id).toBeGreaterThan(-12)
  const atCeiling = Math.abs(top - SFX_CEILING) < 1e-3
  if (atCeiling) expect(level, id).toBeLessThanOrEqual(SFX_TARGET_LUFS + 0.1)
  else expect(level, id).toBeCloseTo(SFX_TARGET_LUFS, 0)
  expect(level, id).toBeGreaterThan(SFX_TARGET_LUFS - 10)
  let sum = 0
  for (const v of x) sum += v
  expect(Math.abs(sum / x.length), id).toBeLessThan(2e-3)
  expect(Math.abs(x[0]!), id).toBeLessThan(1e-4)
  expect(Math.abs(x[x.length - 1]!), id).toBeLessThan(1e-4)
  const head = peak(x.subarray(0, Math.round(rate * 0.00025)))
  const tail = peak(x.subarray(x.length - Math.round(rate * 0.001)))
  expect(head / top, id).toBeLessThan(0.2)
  expect(tail / top, id).toBeLessThan(0.02)
}
/** the first 22 sounds; the later ones are checked by their own tests (src/sfx/sfx1, sfx2) */
const FIRST = SFX.slice(0, 22)
const FIRST_IDS = FIRST.map((s) => s.id)

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const db = (x: number) => 20 * Math.log10(x)

// a busy machine renders the first 22 sounds slowly; each test renders them at most twice
describe('sfx', { timeout: 300_000 }, () => {
  it('lists every id once, in the order of the ids', () => {
    expect(SFX.map((s) => s.id)).toEqual(SFX_IDS)
    expect(new Set(SFX_IDS).size).toBe(SFX_IDS.length)
    // only the first 101 have file names of their own (docs/spec/sound-effects.md, Adding sounds)
    for (const s of SFX.slice(0, 101)) expect(s.file).toMatch(/^[a-z]+\.wav$/)
    for (const s of SFX.slice(101)) expect(s.file).toBe(`${s.id}.wav`)
    expect(isSfxId('applause')).toBe(true)
    expect(isSfxId('explode')).toBe(false)
    expect(isSfxId(3)).toBe(false)
  })

  it('measures loudness as ITU-R BS.1770 does for a 1 kHz sine', () => {
    const x = new Float32Array(RATE)
    for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE)
    // a full-scale 997 Hz sine in one channel is -3.01 LKFS
    expect(loudness(x, RATE)).toBeCloseTo(db(0.5) - 3.01, 0)
  })

  it('sfx every sound renders deterministically', () => {
    for (const id of FIRST_IDS) {
      const one = renderSfx(id, RATE)
      // a second render, bypassing the cache, is the same sample for sample
      const two = renderSfx(id, RATE, { cache: false })
      expect(two).not.toBe(one)
      expect(
        two.every((v, i) => v === one[i]),
        id,
      ).toBe(true)
      expect(renderSfx(id, RATE)).toBe(one)
    }
  })

  it('sfx every sound is short and lasts its listed length', () => {
    for (const s of FIRST) {
      const seconds = renderSfx(s.id, RATE).length / RATE
      expect(seconds, s.id).toBeCloseTo(s.seconds, 2)
      expect(seconds, s.id).toBeLessThanOrEqual(
        s.id === 'applause' || s.id === 'drum-roll' ? 3.5 : 2.5,
      )
    }
  })

  it('sfx every sound peaks under -1 dBFS, is normalised to the common loudness, has no DC offset and fades in and out without a click', () => {
    for (const id of FIRST_IDS) {
      const x = renderSfx(id, RATE)
      expect(x.every(Number.isFinite), id).toBe(true)
      finished(id, x, RATE)
    }
  })

  it('every Claude author of a sound or an instrument is in full', () => {
    // docs/spec/author-names.md
    const problems = [
      ...SFX.map((s) => claudeNameProblem(s.author) && s.id),
      ...PRESET_NAMES.map((p) => claudeNameProblem(presetAuthor(p)) && p),
    ].filter(Boolean)
    expect(problems).toEqual([])
  })

  it('every sound has an author', () => {
    for (const s of FIRST)
      expect(s.author, s.id).toBe(
        s.id === 'applause' ? 'GPT 6.1 Sol xhigh' : 'Claude Opus 5.5 medium',
      )
    for (const s of SFX.slice(22, 101)) expect(s.author, s.id).toBe('GPT 6.2 Astra xhigh')
    for (const s of SFX) expect(s.author, s.id).toBeTruthy()
  })

  it('previewing applause produces a room texture with the measured prominent clap density', () => {
    const x = renderSfx('applause', SFX_FILE_RATE)
    // AudioSea's reference: 12.1875 prominent peaks/s with this unchanged detector.
    const rate = onsetsPerSecond(x, SFX_FILE_RATE)
    expect(rate).toBeGreaterThanOrEqual(12.1875 * 0.7)
    expect(rate).toBeLessThanOrEqual(12.1875 * 1.3)
    const energy = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v * v, 0)
    // A dense field stays audible between the prominent claps, including its room tail.
    for (let at = 0.3; at < 2.7; at += 0.1) {
      const e = energy(
        x.subarray(Math.round(at * SFX_FILE_RATE), Math.round((at + 0.04) * SFX_FILE_RATE)),
      )
      expect(e / (0.04 * SFX_FILE_RATE)).toBeGreaterThan(1e-5)
    }
  })

  it('the thud is clearly audible on laptop speakers and still heavy', () => {
    const x = renderSfx('thud', RATE)
    // what a small speaker plays (nothing under 200 Hz) is as loud as the other sounds
    expect(laptopLoudness(x, RATE)).toBeGreaterThan(-22)
    // and a good part of its energy stays under 120 Hz
    const low = svf(svf(Float64Array.from(x), RATE, 'low', 120), RATE, 'low', 120)
    let all = 0
    let under = 0
    for (let i = 0; i < x.length; i++) {
      all += x[i]! ** 2
      under += low[i]! ** 2
    }
    expect(under / all).toBeGreaterThan(0.2)
  })

  it('renders at any sample rate with the same length', () => {
    for (const id of ['click', 'applause'] as const) {
      const low = renderSfx(id, SFX_FILE_RATE)
      expect(low.length / SFX_FILE_RATE).toBeCloseTo(renderSfx(id, RATE).length / RATE, 2)
      expect(peak(low)).toBeLessThanOrEqual(SFX_CEILING + 1e-6)
    }
  })

  it('sfx wav files say which GladOffice sound they are', () => {
    const wav = sfxWav('coin')
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(wav.length - 8)
    expect(view.getUint32(24, true)).toBe(SFX_FILE_RATE)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint16(34, true)).toBe(16)
    expect(sfxFromWav(wav)).toBe('coin')
    expect(sfxWav('coin')).toEqual(wav)
    // a WAV without the marker, or with someone else's, is not ours
    expect(sfxFromWav(encodeWav([renderSfx('coin', SFX_FILE_RATE)], SFX_FILE_RATE))).toBeNull()
    expect(
      sfxFromWav(
        encodeWav([new Float32Array(10)], 8000, 16, { ISFT: 'Other', ICMT: 'gladoffice-sfx:pop' }),
      ),
    ).toBeNull()
    expect(sfxFromWav(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
