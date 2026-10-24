// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
/// <reference types="node" />
import { encodeWav } from '@gladoffice/music-core'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { encodeFlac, encodeFlacAudio, quantize } from '../src/flac-encode'

/** deterministic PRNG (mulberry32) */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

function noise(length: number, bits: number, seed: number): Int32Array[] {
  const next = random(seed)
  const span = 2 ** bits
  const half = 2 ** (bits - 1)
  const left = Int32Array.from({ length }, () => Math.floor(next() * span) - half)
  const right = Int32Array.from({ length }, () => Math.floor(next() * span) - half)
  // the extremes, also in opposite channels so the side channel spans bits + 1
  for (let i = 0; i + 3 < length; i += 997) {
    left.set([half - 1, -half, half - 1, -half], i)
    right.set([-half, half - 1, half - 1, -half], i)
  }
  return [left, right]
}

function tonal(length: number, bits: number, sampleRate: number): Int32Array[] {
  const max = 2 ** (bits - 1) - 1
  const left = new Int32Array(length)
  const right = new Int32Array(length)
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate
    const chirp = Math.sin(2 * Math.PI * (200 * t + 300 * t * t))
    const chord =
      Math.sin(2 * Math.PI * 261.63 * t) +
      0.6 * Math.sin(2 * Math.PI * 329.63 * t) +
      0.4 * Math.sin(2 * Math.PI * 392 * t)
    left[i] = Math.round(max * (0.3 * chirp + 0.2 * chord))
    right[i] = Math.round(max * (0.25 * chirp + 0.22 * chord))
  }
  return [left, right]
}

/** interleaved little-endian signed PCM, as FLAC's MD5 defines it */
function pcmBytes(channels: Int32Array[], bits: number): Uint8Array {
  const bytes = bits / 8
  const frames = channels[0]?.length ?? 0
  const out = new Uint8Array(frames * channels.length * bytes)
  let at = 0
  for (let i = 0; i < frames; i++)
    for (const channel of channels)
      for (let b = 0; b < bytes; b++) out[at++] = channel[i]! >> (8 * b)
  return out
}

function streamInfo(file: Uint8Array) {
  expect(new TextDecoder().decode(file.subarray(0, 4))).toBe('fLaC')
  expect(file[4]).toBe(0x80) // last metadata block, type 0 (STREAMINFO)
  expect((file[5]! << 16) | (file[6]! << 8) | file[7]!).toBe(34)
  const s = file.subarray(8, 42)
  const u24 = (at: number) => (s[at]! << 16) | (s[at + 1]! << 8) | s[at + 2]!
  return {
    minBlock: (s[0]! << 8) | s[1]!,
    maxBlock: (s[2]! << 8) | s[3]!,
    minFrame: u24(4),
    maxFrame: u24(7),
    sampleRate: (s[10]! << 12) | (s[11]! << 4) | (s[12]! >> 4),
    channels: ((s[12]! >> 1) & 7) + 1,
    bits: (((s[12]! & 1) << 4) | (s[13]! >> 4)) + 1,
    total:
      (s[13]! & 15) * 2 ** 32 + ((s[14]! << 24) >>> 0) + ((s[15]! << 16) | (s[16]! << 8) | s[17]!),
    md5: Buffer.from(s.subarray(18, 34)).toString('hex'),
  }
}

it("music flac writes a valid STREAMINFO with the PCM's MD5", () => {
  const cases: [Int32Array[], number, 16 | 24][] = [
    [[new Int32Array(0), new Int32Array(0)], 44100, 16],
    [tonal(1, 16, 44100), 44100, 16],
    [tonal(12345, 24, 48000), 48000, 24],
    [noise(9000, 16, 7), 22050, 16],
    [[tonal(5000, 24, 96000)[0]!], 96000, 24],
  ]
  for (const [channels, sampleRate, bits] of cases) {
    const file = encodeFlac(channels, sampleRate, bits)
    const info = streamInfo(file)
    const total = channels[0]!.length
    expect(info).toMatchObject({
      minBlock: 4096,
      maxBlock: 4096,
      sampleRate,
      channels: channels.length,
      bits,
      total,
    })
    expect(info.md5).toBe(createHash('md5').update(pcmBytes(channels, bits)).digest('hex'))
    if (total === 0) {
      expect(file.length).toBe(42)
      expect(info.minFrame).toBe(0)
      expect(info.maxFrame).toBe(0)
    } else {
      expect(info.minFrame).toBeGreaterThan(0)
      expect(info.minFrame).toBeLessThanOrEqual(info.maxFrame)
      expect(info.maxFrame).toBeLessThanOrEqual(file.length - 42)
      // the first frame follows STREAMINFO: sync code, fixed block size
      expect([file[42], file[43]]).toEqual([0xff, 0xf8])
    }
  }
})

it('music flac quantizes like the WAV export', () => {
  const special = [NaN, Infinity, -Infinity, 2, -2, 1, -1, 0, -0, 0.5, -0.5, 1e-9, 3.4e38]
  const next = random(3)
  const left = Float32Array.from([
    ...special,
    ...Array.from({ length: 500 }, () => next() * 2.2 - 1.1),
  ])
  const right = Float32Array.from(left, (v, i) => (i % 2 ? -v : v * 0.75))
  // values exactly halfway between two steps
  for (let i = 0; i < 20; i++) left[i + special.length] = (i - 10 + 0.5) / 32767
  for (const bits of [16, 24] as const) {
    const wav = encodeWav([left, right], 44100, bits)
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
    const [ql, qr] = quantize({ left, right, sampleRate: 44100 }, bits)
    const bytes = bits / 8
    for (let i = 0; i < left.length; i++)
      for (const [c, q] of [ql!, qr!].entries()) {
        const at = 44 + (i * 2 + c) * bytes
        const expected =
          bits === 16
            ? view.getInt16(at, true)
            : view.getUint16(at, true) | (view.getInt8(at + 2) << 16)
        expect(q[i]).toBe(expected)
      }
  }
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
const hasFlac = spawnSync('flac', ['--version'], { stdio: 'ignore' }).status === 0

it.skipIf(!hasFfmpeg)('music flac decodes bit-exactly in FFmpeg', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-flac-'))
  const path = join(directory, 'audio.flac')
  try {
    for (const bits of [16, 24] as const)
      for (const sampleRate of [44100, 48000]) {
        const max = 2 ** (bits - 1) - 1
        const cases: [string, Int32Array[]][] = [
          ['one sample', [Int32Array.of(max), Int32Array.of(-max - 1)]],
          ['4097 samples', tonal(4097, bits, sampleRate)],
          ['12,345 samples', tonal(12345, bits, sampleRate)],
          ['silence', [new Int32Array(9000), new Int32Array(9000)]],
          ['DC', [new Int32Array(5000).fill(-1234), new Int32Array(5000).fill(max)]],
          ['noise', noise(20000, bits, bits + sampleRate)],
          ['mono tone', [tonal(10000, bits, sampleRate)[0]!]],
          ['mono noise', [noise(5000, bits, 11)[1]!]],
          [
            'tone and noise',
            tonal(30000, bits, sampleRate).map((c, k) => {
              const n = noise(30000, bits - 6, k + 5)[k]!
              return c.map((v, i) => v + n[i]!)
            }),
          ],
        ]
        for (const [name, channels] of cases) {
          const label = `${name}, ${bits}-bit, ${sampleRate} Hz`
          writeFileSync(path, encodeFlac(channels, sampleRate, bits))
          const result = spawnSync(
            'ffmpeg',
            ['-v', 'error', '-i', path, '-f', 's32le', '-c:a', 'pcm_s32le', 'pipe:1'],
            { maxBuffer: 64 * 1024 * 1024 },
          )
          expect(result.status, `${label}: ${result.stderr?.toString()}`).toBe(0)
          expect(result.stderr.toString(), label).toBe('')
          const decoded = new Int32Array(Uint8Array.from(result.stdout).buffer)
          const count = channels.length
          expect(decoded.length, label).toBe(channels[0]!.length * count)
          const shift = 32 - bits
          let mismatches = 0
          for (let i = 0; i < decoded.length; i++)
            if (decoded[i]! >> shift !== channels[i % count]![Math.floor(i / count)]) mismatches++
          expect(mismatches, label).toBe(0)
          const probe = spawnSync('ffprobe', [
            '-v',
            'error',
            '-show_entries',
            'stream=sample_rate,channels,bits_per_raw_sample',
            '-of',
            'json',
            path,
          ])
          expect(probe.status, label).toBe(0)
          expect(JSON.parse(probe.stdout.toString()).streams[0], label).toMatchObject({
            sample_rate: String(sampleRate),
            channels: count,
            bits_per_raw_sample: String(bits),
          })
          if (hasFlac) {
            const test = spawnSync('flac', ['-t', '-s', path])
            expect(test.status, `${label}: ${test.stderr?.toString()}`).toBe(0)
          }
        }
      }
  } finally {
    try {
      unlinkSync(path)
    } catch {
      // nothing was written
    }
    rmdirSync(directory)
  }
})

it('music flac compresses tonal audio and stays near the PCM size for noise', () => {
  const sampleRate = 44100
  const length = sampleRate * 5
  for (const bits of [16, 24] as const) {
    const pcm = length * 2 * (bits / 8)
    const tone = encodeFlac(tonal(length, bits, sampleRate), sampleRate, bits)
    const hiss = encodeFlac(noise(length, bits, 42), sampleRate, bits)
    console.info(
      `FLAC ${bits}-bit: tone ${((tone.length / pcm) * 100).toFixed(1)} %, noise ${((hiss.length / pcm) * 100).toFixed(2)} % of PCM`,
    )
    expect(tone.length).toBeLessThanOrEqual(pcm * 0.6)
    expect(hiss.length).toBeLessThanOrEqual(pcm * 1.01 + 42)
  }
  // the float entry point quantizes to 24 bits by default
  const left = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10))
  const buffer = { left, right: left, sampleRate }
  expect(encodeFlacAudio(buffer)).toEqual(encodeFlac(quantize(buffer, 24), sampleRate, 24))
  expect(streamInfo(encodeFlacAudio(buffer, 16)).bits).toBe(16)
})
