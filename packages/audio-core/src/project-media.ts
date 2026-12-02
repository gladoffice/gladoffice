// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladaudio`'s sounds (docs/format/gladaudio.md, Media): which format a file's bytes are,
 * how many frames a WAV or FLAC header promises before it is decoded (Security, Sizes before
 * decoding), and the bytes of a render source: a 24-bit FLAC, or a float WAV when a sample
 * lies beyond ±1. DOM-free.
 */
import { streamInfo } from './flac-decode'
import type { Channels } from './model'
import type { MediaExt } from './project-fields'
import { isWav } from './wav'

/**
 * 32-bit float WAV (WAVE_FORMAT_IEEE_FLOAT, with its `fact` chunk): samples beyond ±1 kept,
 * for a render source that has them (docs/format/gladaudio.md, Media). Here, not in `wav.ts`,
 * so the editor's first open does not carry it.
 */
function writeFloatWav(channels: Channels, sampleRate: number): Uint8Array {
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

const tag = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** the extension a sound file's bytes are, by its first bytes, or undefined */
export function mediaExtOf(b: Uint8Array): MediaExt | undefined {
  if (b.length < 12) return undefined
  if (isWav(b)) return 'wav'
  const head = tag(b, 0)
  if (head === 'fLaC') return 'flac'
  if (head === 'OggS') return tag(b, 28, 8) === 'OpusHead' ? 'opus' : 'ogg'
  if (tag(b, 4) === 'ftyp') return 'm4a'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'weba'
  if (tag(b, 0, 3) === 'ID3') return 'mp3'
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return (b[1]! & 0x06) === 0 ? 'aac' : 'mp3'
  return undefined
}

/** an entry's extension and the bytes agree (`ogg` and `opus` are both Ogg) */
export function extensionAgrees(ext: string, bytes: Uint8Array): boolean {
  const sniffed = mediaExtOf(bytes)
  if (ext === 'ogg' || ext === 'opus') return sniffed === 'ogg' || sniffed === 'opus'
  return sniffed === ext
}

/** the frames and channels a WAV or FLAC header promises, or undefined for other formats */
export function headerFrames(b: Uint8Array): { frames: number; channels: number } | undefined {
  if (tag(b, 0) === 'fLaC') {
    const info = streamInfo(b)
    return { frames: info.total, channels: info.channels }
  }
  if (!isWav(b)) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let channels = 0
  let align = 0
  for (let at = 12; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true)
    if (tag(b, at) === 'fmt ' && at + 22 <= b.length) {
      channels = view.getUint16(at + 10, true)
      align = view.getUint16(at + 20, true)
    } else if (tag(b, at) === 'data')
      return {
        frames: align ? Math.floor(Math.min(size, b.length - at - 8) / align) : 0,
        channels,
      }
    at += 8 + size + (size % 2)
  }
  return { frames: 0, channels }
}

/** a render source's file: 24-bit FLAC, or 32-bit float WAV when a sample passes ±1 */
export async function renderSourceBytes(channels: Channels, rate: number): Promise<Uint8Array> {
  const over = channels.some((c) => c.some((v) => v > 1 || v < -1))
  if (over) return writeFloatWav(channels, rate)
  return (await import('./flac')).encodeFlacFile(channels, rate, 24)
}
