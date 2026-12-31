// SPDX-License-Identifier: Apache-2.0
/**
 * Which speaker each of a sound's channels is for (docs/spec/audio.md, Formats), noted by the
 * readers beside the decoded channels: a 3.1 sound has as many as one of four corners. DOM-free.
 */
import type { Channels } from './model'

/** the comment FFmpeg and flac keep a layout in that a FLAC's channel count does not say */
export const MASK_COMMENT = 'WAVEFORMATEXTENSIBLE_CHANNEL_MASK'

/** a WAV channel mask's speakers from its lowest bit on, which is their order in the file */
const SPEAKERS = ['L', 'R', 'C', 'LFE', 'Lb', 'Rb', 'Lc', 'Rc', 'Cs', 'Ls', 'Rs']

/** each surround layout's channels by their count, for a file that names none (WAV/SMPTE order) */
const LAYOUTS: Record<number, string[]> = {
  3: ['L', 'R', 'C'],
  4: ['L', 'R', 'Ls', 'Rs'],
  5: ['L', 'R', 'C', 'Ls', 'Rs'],
  6: ['L', 'R', 'C', 'LFE', 'Ls', 'Rs'],
  7: ['L', 'R', 'C', 'LFE', 'Cs', 'Ls', 'Rs'],
  8: ['L', 'R', 'C', 'LFE', 'Lb', 'Rb', 'Ls', 'Rs'],
}

const masks = new WeakMap<Channels, number>()

/** notes the mask a file gives its channels (0 or none: it names no speakers) */
export function noteSpeakers(channels: Channels, mask: number | undefined): Channels {
  if (mask && channels.length > 2) masks.set(channels, mask)
  return channels
}

export const speakersOf = (channels: Channels): number | undefined => masks.get(channels)

/** the speakers of a surround sound's channels; undefined for mono, stereo and over eight */
export function layoutOf(channels: Channels): string[] | undefined {
  const mask = masks.get(channels) ?? 0
  const named = SPEAKERS.filter((_, bit) => (mask >> bit) & 1)
  // a mask with speakers above the listener, or of another count, says nothing we can use
  return mask >> SPEAKERS.length === 0 && named.length === channels.length
    ? named
    : LAYOUTS[channels.length]
}

/** the mask in a FLAC's comments, which its decoders do not hand on */
export function flacSpeakers(bytes: Uint8Array): number | undefined {
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'fLaC') return undefined
  for (let at = 4; at + 4 <= bytes.length;) {
    const size = (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!
    const end = at + 4 + size
    if ((bytes[at]! & 0x7f) === 4) {
      const text = new TextDecoder('latin1').decode(bytes.subarray(at + 4, end))
      return Number(
        new RegExp(`${MASK_COMMENT}=(0x[0-9a-f]{1,8}|[0-9]{1,10})`, 'i').exec(text)?.[1] ?? 0,
      )
    }
    if (bytes[at]! & 0x80) return undefined
    at = end
  }
  return undefined
}
