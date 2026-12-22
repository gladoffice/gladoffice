// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
/// <reference types="node" />
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodeMp3 } from '@gladoffice/audio-core/encoders/mp3'

beforeEach(() => {
  const binary = readFileSync(
    new URL('../../../packages/audio-core/src/encoders/rusty_mp3.wasm', import.meta.url),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(binary)),
  )
})
afterEach(() => vi.unstubAllGlobals())

function signal(length: number, sampleRate = 44100) {
  const left = Float32Array.from({ length }, (_, i) => {
    const t = i / sampleRate
    return 0.5 * Math.sin(2 * Math.PI * (300 * t + 40000 * t * t))
  })
  const right = Float32Array.from(left, (value) => value * 0.6)
  return { left, right, sampleRate }
}

function info(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = 36 // MPEG-1 stereo: header + side information
  // not `Info`, under which Apple's decoder cuts the end off (tools/mp3-wasm/README.md)
  expect(new TextDecoder().decode(bytes.subarray(tag, tag + 4))).toBe('Xing')
  expect(view.getUint32(tag + 4)).toBe(15) // frame/byte counts, TOC and quality
  const extension = tag + 120
  expect(new TextDecoder().decode(bytes.subarray(extension, extension + 9))).toBe('LAMErusty')
  return {
    frames: view.getUint32(tag + 8),
    size: view.getUint32(tag + 12),
    delay: (bytes[extension + 21]! << 4) | (bytes[extension + 22]! >>> 4),
    padding: ((bytes[extension + 22]! & 15) << 8) | bytes[extension + 23]!,
  }
}

it('music mp3 encodes stereo audio into decodable CBR frames', async () => {
  for (const sampleRate of [44100, 48000]) {
    const bytes = await encodeMp3(signal(sampleRate, sampleRate))
    let at = 0,
      frames = 0,
      priorMainBytes = 0
    while (at < bytes.length) {
      expect(bytes[at]).toBe(0xff)
      expect(bytes[at + 1]! & 0xfe).toBe(0xfa)
      expect(bytes[at + 2]! >>> 4).toBe(11) // 192 kbit/s CBR
      expect((bytes[at + 2]! >>> 2) & 3).toBe(sampleRate === 44100 ? 0 : 1)
      expect(bytes[at + 3]! >>> 6).toBe(1) // joint stereo, including the tag frame
      const length = Math.floor((144000 * 192) / sampleRate) + ((bytes[at + 2]! >>> 1) & 1)
      const side = at + 4
      const reservoir = (bytes[side]! << 1) | (bytes[side + 1]! >>> 7)
      expect(reservoir).toBeLessThanOrEqual(Math.min(511, priorMainBytes))
      let bits = 0
      for (let record = 0; record < 4; record++) {
        let size = 0
        for (let bit = 0; bit < 12; bit++) {
          const p = 20 + record * 59 + bit
          size = (size << 1) | ((bytes[side + (p >>> 3)]! >>> (7 - (p & 7))) & 1)
        }
        bits += size
      }
      expect(bits).toBeLessThanOrEqual((length - 36 + reservoir) * 8)
      if (frames > 0) priorMainBytes += length - 36
      at += length
      frames++
    }
    expect(at).toBe(bytes.length)
    expect(info(bytes)).toMatchObject({ frames: frames - 1, size: bytes.length })
  }
})

it('music mp3 sanitizes PCM without changing playback samples', async () => {
  const dirty = signal(2205)
  dirty.left.set([NaN, Infinity, -Infinity, 2, -2, 3.4e38])
  dirty.right.set([-3.4e38, NaN, Infinity, -Infinity, -5, 5])
  const original = dirty.left.slice()
  const clean = {
    ...dirty,
    left: Float32Array.from(dirty.left, (v) =>
      Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0,
    ),
    right: Float32Array.from(dirty.right, (v) =>
      Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0,
    ),
  }
  expect(await encodeMp3(dirty)).toEqual(await encodeMp3(clean))
  expect(dirty.left).toEqual(original)
})

it('music mp3 flushes short inputs with exact gapless Xing fields', async () => {
  for (const sampleRate of [44100, 48000]) {
    for (const length of [1, 1151, 1152, 1153, sampleRate / 20]) {
      const bytes = await encodeMp3(signal(length, sampleRate))
      const tag = info(bytes)
      expect(tag.frames).toBeGreaterThanOrEqual(2)
      expect(tag.delay).toBe(528)
      expect(tag.padding).toBe(tag.frames * 1152 - length - 528)
      expect(tag.padding).toBeLessThan(4096)
      expect(tag.size).toBe(bytes.length)
    }
  }
})

it('music mp3 produces deterministic bytes', async () => {
  expect(await encodeMp3(signal(2205))).toEqual(await encodeMp3(signal(2205)))
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
function decode(bytes: Uint8Array) {
  // FFmpeg needs a seekable input to apply the end discard, as with a downloaded file.
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-mp3-'))
  const path = join(directory, 'audio.mp3')
  try {
    writeFileSync(path, bytes)
    // FFmpeg 8.0.1's automatic probe mistakes the 1152-sample 44.1 kHz chirp for VVC.
    const result = spawnSync(
      'ffmpeg',
      ['-v', 'warning', '-f', 'mp3', '-i', path, '-f', 'f32le', 'pipe:1'],
      { maxBuffer: 1024 * 1024 },
    )
    expect(result.status, result.stderr?.toString()).toBe(0)
    expect(result.stderr.toString()).toBe('')
    return new Float32Array(Uint8Array.from(result.stdout).buffer)
  } finally {
    unlinkSync(path)
    rmdirSync(directory)
  }
}

it.skipIf(!hasFfmpeg)(
  'music mp3 decodes exact lengths and preserves the aligned tail in FFmpeg',
  async () => {
    for (const sampleRate of [44100, 48000]) {
      for (const length of [1, 1151, 1152, 1153, sampleRate / 20]) {
        const input = signal(length, sampleRate)
        const bytes = await encodeMp3(input)
        const output = decode(bytes)
        expect(output.length / 2).toBe(length)
        console.info(
          `MP3 ${sampleRate} Hz: ${length} samples -> ${output.length / 2} samples (${((output.length / 2 / sampleRate) * 1000).toFixed(6)} ms)`,
        )
        if (length !== sampleRate / 20) continue
        // Ignore the extension's encoder signature to measure the untrimmed codec delay.
        const untrimmed = bytes.slice()
        untrimmed.set(new TextEncoder().encode('rusty_mp3'), 36 + 120)
        const raw = decode(untrimmed)
        let bestLag = 0,
          bestError = Infinity
        for (let lag = 900; lag <= 1200; lag++) {
          let error = 0
          for (let i = 100; i < length; i++) error += (raw[(i + lag) * 2]! - input.left[i]!) ** 2
          if (error < bestError) {
            bestError = error
            bestLag = lag
          }
        }
        expect(bestLag).toBe(1057)
        console.info(`MP3 ${sampleRate} Hz measured encoder + decoder delay: ${bestLag} samples`)
        let error = 0,
          energy = 0
        for (let i = length - 400; i < length; i++) {
          error += (output[i * 2]! - input.left[i]!) ** 2
          energy += input.left[i]! ** 2
        }
        expect(error / energy).toBeLessThan(0.1)
      }
    }
  },
)
