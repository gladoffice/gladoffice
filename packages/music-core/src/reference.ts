// SPDX-License-Identifier: Apache-2.0
/**
 * The song's reference recording (docs/spec/music/reference.md): the file describes it and
 * never holds it; an export aligns it to bar 1 and mixes it. DOM-free, so the editor and the
 * command line write the same samples.
 */
import type { StereoBuffer } from './synth/render'

export interface MusicReference {
  name: string
  /** SHA-256 of the file's bytes, lowercase hex: how the device finds them again */
  hash: string
  size: number
  /** where bar 1 starts in the recording, ms (negative: before the recording starts) */
  offsetMs: number
  volume: number
  muted: boolean
}

export const REFERENCE_HASH = /^[0-9a-f]{64}$/
export const MAX_REFERENCE_OFFSET_MS = 3_600_000
export const MAX_REFERENCE_VOLUME = 2
export const REFERENCE_MIXES = ['score', 'both', 'reference'] as const
export type ReferenceMix = (typeof REFERENCE_MIXES)[number]

/** The decoded recording: one or more channels at one rate. */
export interface ReferenceAudio {
  channels: Float32Array[]
  sampleRate: number
}

/**
 * Each channel from sample `offset` (negative: that many samples of silence first), exactly
 * `length` samples long, silence past the recording's end.
 */
export function alignReference(
  channels: Float32Array[],
  offset: number,
  length: number,
): Float32Array[] {
  return channels.map((channel) => {
    const out = new Float32Array(length)
    const from = Math.max(0, offset)
    const to = Math.max(from, Math.min(channel.length, offset + length))
    // a recording that starts after the end leaves the whole length silent
    if (to > from) out.set(channel.subarray(from, to), from - offset)
    return out
  })
}

/** The first `frames` samples of the channels, averaged: what `detectTempo` hears. */
export function monoHead(channels: Float32Array[], frames: number): Float32Array {
  const mono = new Float32Array(Math.min(frames, channels[0]?.length ?? 0))
  for (const channel of channels)
    for (let i = 0; i < mono.length; i++) mono[i]! += channel[i]! / channels.length
  return mono
}

/**
 * `alignReference` of the channel resampled by `ratio`, resampling only the samples it keeps,
 * so a short render of a long take never holds the whole take twice. Linear: a reference only
 * needs to be heard in time, not mastered.
 */
function resampleAligned(
  channel: Float32Array,
  ratio: number,
  offset: number,
  length: number,
): Float32Array {
  const out = new Float32Array(length)
  const end = Math.floor(channel.length * ratio)
  for (let i = Math.max(0, -offset); i < length && offset + i < end; i++) {
    const x = (offset + i) / ratio
    const k = Math.floor(x)
    const a = channel[k] ?? 0
    out[i] = a + ((channel[k + 1] ?? a) - a) * (x - k)
  }
  return out
}

/**
 * The export's audio for `mix`: the score as it is, the score plus the recording at its
 * volume, or the recording alone at its own level. `from` is the score time, in seconds, of
 * the buffer's first sample (a render from `--start`). The recording starts at bar 1
 * whatever `offsetMs` says and is exactly as long as the score's buffer.
 */
export function mixReference(
  score: StereoBuffer,
  audio: ReferenceAudio,
  reference: Pick<MusicReference, 'offsetMs' | 'volume'>,
  mix: ReferenceMix,
  from = 0,
): StereoBuffer {
  if (mix === 'score') return score
  const rate = score.sampleRate
  const offset = Math.round((reference.offsetMs / 1000 + from) * rate)
  const length = score.left.length
  const channels = audio.channels.slice(0, 2)
  const [left = new Float32Array(length), right = left.slice()] =
    audio.sampleRate === rate
      ? alignReference(channels, offset, length)
      : channels.map((c) => resampleAligned(c, rate / audio.sampleRate, offset, length))
  if (mix === 'reference') return { left, right, sampleRate: rate }
  const gain = reference.volume
  const add = (a: Float32Array, b: Float32Array) => a.map((x, i) => x + b[i]! * gain)
  return { left: add(score.left, left), right: add(score.right, right), sampleRate: rate }
}
