// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  SFX,
  SFX_FILE_RATE,
  SFX_IDS,
  isRecorded,
  isSfxId,
  laptopLoudness,
  loudness,
  preloadSfx,
  renderSfx,
  sfxFileUrl,
  sfxFromWav,
  sfxInfo,
  sfxWav,
  SFX_CEILING,
  SFX_TARGET_LUFS,
} from '../src/sfx'
import { svf } from '../src/sfx/dsp'
import { encodeWav } from '../src/wav'

const RATE = 44_100
/** the synthesized sounds, and the recorded ones (assets/sfx) */
const SYNTH = SFX_IDS.filter((id) => !isRecorded(id))
const RECORDED = SFX_IDS.filter(isRecorded)

/** a 16-bit mono WAV's samples and rate */
function pcm(bytes: Uint8Array): { x: Float32Array; rate: number; channels: number; bits: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 12
  while (String.fromCharCode(...bytes.subarray(at, at + 4)) !== 'data')
    at += 8 + view.getUint32(at + 4, true)
  const n = view.getUint32(at + 4, true) / 2
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = view.getInt16(at + 8 + 2 * i, true) / 32767
  return {
    x,
    rate: view.getUint32(24, true),
    channels: view.getUint16(22, true),
    bits: view.getUint16(34, true),
  }
}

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
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const db = (x: number) => 20 * Math.log10(x)

// a busy machine renders the 22 sounds slowly; each test renders them at most twice
describe('sfx', { timeout: 300_000 }, () => {
  it('lists 22 sounds with unique ids and file names', () => {
    expect(SFX.length).toBe(22)
    expect(new Set(SFX_IDS).size).toBe(22)
    expect(new Set(SFX.map((s) => s.file)).size).toBe(22)
    for (const s of SFX) expect(s.file).toMatch(/^[a-z]+\.wav$/)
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
    for (const id of SYNTH) {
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
    for (const s of SFX) {
      const seconds = isRecorded(s.id)
        ? pcm(readFileSync(sfxFileUrl(s.id, 'wav')!)).x.length / SFX_FILE_RATE
        : renderSfx(s.id, RATE).length / RATE
      expect(seconds, s.id).toBeCloseTo(s.seconds, 2)
      expect(seconds, s.id).toBeLessThanOrEqual(
        s.id === 'applause' || s.id === 'drum-roll' ? 3.5 : 2.5,
      )
    }
  })

  it('sfx every sound peaks under -1 dBFS, is normalised to the common loudness, has no DC offset and fades in and out without a click', () => {
    for (const id of SYNTH) {
      const x = renderSfx(id, RATE)
      expect(x.every(Number.isFinite), id).toBe(true)
      finished(id, x, RATE)
    }
    // the recordings, as their 16-bit files hold them
    for (const id of RECORDED) {
      const { x, rate } = pcm(readFileSync(sfxFileUrl(id, 'wav')!))
      finished(id, x, rate, 1e-4)
    }
  })

  it('every sound has an author; a recording its source and a CC0 or public domain licence', () => {
    for (const s of SFX) {
      const info = sfxInfo(s.id)
      expect(info.author.length, s.id).toBeGreaterThan(0)
      if (info.recorded) {
        expect(info.recorded.source, s.id).toMatch(
          /^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\/$/,
        )
        expect(['CC0-1.0', 'public domain']).toContain(info.recorded.licence)
        expect(info.recorded.source).toContain(`/people/${info.author}/`)
      } else expect(info.author, s.id).toBe('Claude Opus 5.5')
    }
    expect(RECORDED).toEqual(['applause', 'camera', 'cash-register', 'hammer', 'page-turn'])
  })

  it('the recorded sounds are small marked files: mono 22.05 kHz WAV and Ogg Opus under 40 KB', async () => {
    for (const id of RECORDED) {
      expect(() => renderSfx(id, RATE)).toThrow()
      const wav = readFileSync(sfxFileUrl(id, 'wav')!)
      const { rate, channels, bits } = pcm(wav)
      expect([rate, channels, bits], id).toEqual([SFX_FILE_RATE, 1, 16])
      expect(sfxFromWav(wav), id).toBe(id)
      const ogg = readFileSync(sfxFileUrl(id, 'ogg')!)
      expect(String.fromCharCode(...ogg.subarray(0, 4))).toBe('OggS')
      expect(Buffer.from(ogg).includes('OpusHead')).toBe(true)
      expect(ogg.length, id).toBeLessThan(40 * 1024)
    }
    expect(sfxFileUrl('coin', 'wav')).toBeNull()
    await preloadSfx(['hammer', 'coin'])
    expect(sfxWav('hammer')).toEqual(new Uint8Array(readFileSync(sfxFileUrl('hammer', 'wav')!)))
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
    for (const id of ['click', 'drum-roll'] as const) {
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
