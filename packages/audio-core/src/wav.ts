// SPDX-License-Identifier: Apache-2.0
/**
 * WAV reading and writing (docs/spec/audio.md, Formats). Reads PCM (8, 16, 24 and 32-bit),
 * IEEE float (32 and 64-bit) and WAVE_FORMAT_EXTENSIBLE, in RIFF or in RF64/BW64 (the >4 GB
 * form: its 0xFFFFFFFF data size reads as the bytes there are); writes 16 or 24-bit PCM.
 */
import type { Channels } from './model'

export interface WavAudio {
  sampleRate: number
  channels: Channels
  /** bits per sample in the file (16 for 8-bit, as the editor saves it) */
  bits: number
}

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

export function isWav(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    ['RIFF', 'RF64', 'BW64'].includes(tag(bytes, 0)) &&
    tag(bytes, 8) === 'WAVE'
  )
}

export function readWav(bytes: Uint8Array): WavAudio {
  if (!isWav(bytes)) throw new Error('Not a WAV file.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let format = 0,
    count = 0,
    sampleRate = 0,
    bits = 0,
    align = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(bytes, at)
    const size = view.getUint32(at + 4, true)
    const body = at + 8
    if (id === 'fmt ') {
      format = view.getUint16(body, true)
      count = view.getUint16(body + 2, true)
      sampleRate = view.getUint32(body + 4, true)
      align = view.getUint16(body + 12, true)
      bits = view.getUint16(body + 14, true)
      // WAVE_FORMAT_EXTENSIBLE: the sub-format GUID starts with the real format tag
      if (format === 0xfffe && size >= 40) format = view.getUint16(body + 24, true)
    } else if (id === 'data') {
      if (!count || !sampleRate) break
      const float = format === 3
      if (!(format === 1 || float) || (float && bits !== 32 && bits !== 64))
        throw new Error('This WAV encoding is not supported.')
      const width = bits / 8
      if (![1, 2, 3, 4, 8].includes(width) || align < width * count)
        throw new Error('This WAV encoding is not supported.')
      const frames = Math.floor(Math.min(size, bytes.length - body) / align)
      const channels = Array.from({ length: count }, () => new Float32Array(frames))
      for (let i = 0; i < frames; i++)
        for (let c = 0; c < count; c++) {
          const p = body + i * align + c * width
          channels[c]![i] = float
            ? bits === 32
              ? view.getFloat32(p, true)
              : view.getFloat64(p, true)
            : width === 1
              ? (bytes[p]! - 128) / 128
              : width === 2
                ? view.getInt16(p, true) / 32768
                : width === 3
                  ? (((bytes[p]! | (bytes[p + 1]! << 8) | (bytes[p + 2]! << 16)) << 8) >> 8) /
                    8388608
                  : view.getInt32(p, true) / 2147483648
        }
      return { sampleRate, channels, bits: float ? 32 : Math.max(16, bits) }
    }
    at = body + size + (size % 2)
  }
  throw new Error('This WAV file has no audio.')
}

/**
 * 32-bit float WAV (WAVE_FORMAT_IEEE_FLOAT, with its `fact` chunk): samples beyond ±1 kept,
 * for a project's render source that has them (docs/format/gladaudio.md, Media)
 */
export function writeFloatWav(channels: Channels, sampleRate: number): Uint8Array {
  const count = channels.length
  const frames = channels[0]?.length ?? 0
  const size = frames * count * 4
  const out = new Uint8Array(58 + size)
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 18, true)
  view.setUint16(20, 3, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * 4, true)
  view.setUint16(32, count * 4, true)
  view.setUint16(34, 32, true)
  view.setUint16(36, 0, true)
  text(38, 'fact')
  view.setUint32(42, 4, true)
  view.setUint32(46, frames, true)
  text(50, 'data')
  view.setUint32(54, size, true)
  let at = 58
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < count; c++, at += 4) view.setFloat32(at, channels[c]![i]! || 0, true)
  return out
}

/** 16 or 24-bit PCM; samples are clamped to ±1 and rounded */
export function writeWav(channels: Channels, sampleRate: number, bits: 16 | 24 = 16): Uint8Array {
  const count = channels.length
  const frames = channels[0]?.length ?? 0
  const width = bits / 8
  const size = frames * count * width
  const out = new Uint8Array(44 + size + (size % 2))
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i)
  }
  text(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * width, true)
  view.setUint16(32, count * width, true)
  view.setUint16(34, bits, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  const scale = bits === 16 ? 32768 : 8388608
  let at = 44
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < count; c++) {
      const v = Math.max(-scale, Math.min(scale - 1, Math.round(channels[c]![i]! * scale))) || 0
      if (bits === 16) view.setInt16(at, v, true)
      else {
        out[at] = v & 0xff
        out[at + 1] = (v >> 8) & 0xff
        out[at + 2] = (v >> 16) & 0xff
      }
      at += width
    }
  return out
}
