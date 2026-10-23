// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  SFX,
  SFX_FILE_RATE,
  SFX_IDS,
  isSfxId,
  loudness,
  renderSfx,
  sfxFromWav,
  sfxWav,
  SFX_CEILING,
  SFX_TARGET_LUFS,
} from '../src/sfx'
import { encodeWav } from '../src/wav'

const RATE = 44_100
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
    for (const id of SFX_IDS) {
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
      const seconds = renderSfx(s.id, RATE).length / RATE
      expect(seconds, s.id).toBeCloseTo(s.seconds, 2)
      expect(seconds, s.id).toBeLessThanOrEqual(
        s.id === 'applause' || s.id === 'drum-roll' ? 3.5 : 2.5,
      )
    }
  })

  it('sfx every sound peaks under -1 dBFS and is normalised to the common loudness', () => {
    for (const id of SFX_IDS) {
      const x = renderSfx(id, RATE)
      const top = peak(x)
      const level = loudness(x, RATE)
      expect(top, id).toBeLessThanOrEqual(SFX_CEILING + 1e-6)
      expect(db(top), id).toBeGreaterThan(-12)
      // at the target, or held at the peak ceiling below it (short sounds)
      const atCeiling = Math.abs(top - SFX_CEILING) < 1e-4
      if (atCeiling) expect(level, id).toBeLessThanOrEqual(SFX_TARGET_LUFS + 0.1)
      else expect(level, id).toBeCloseTo(SFX_TARGET_LUFS, 1)
      expect(level, id).toBeGreaterThan(SFX_TARGET_LUFS - 10)
    }
  })

  it('sfx every sound has no DC offset and fades in and out without a click', () => {
    for (const id of SFX_IDS) {
      const x = renderSfx(id, RATE)
      const top = peak(x)
      let sum = 0
      for (const v of x) sum += v
      expect(Math.abs(sum / x.length), id).toBeLessThan(2e-3)
      expect(Math.abs(x[0]!), id).toBeLessThan(1e-6)
      expect(Math.abs(x[x.length - 1]!), id).toBeLessThan(1e-6)
      // the first 0.25 ms and the last 1 ms are inside the fades
      const head = peak(x.subarray(0, Math.round(RATE * 0.00025)))
      const tail = peak(x.subarray(x.length - Math.round(RATE * 0.001)))
      expect(head / top, id).toBeLessThan(0.2)
      expect(tail / top, id).toBeLessThan(0.02)
      expect(x.every(Number.isFinite), id).toBe(true)
    }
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
