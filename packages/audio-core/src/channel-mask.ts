// SPDX-License-Identifier: Apache-2.0
/**
 * Which speaker each channel is for, as a WAV's channel mask (docs/format/gladaudio.md, One save
 * rule). DOM-free.
 */
import { ascii, concat, utf8 } from './tags'

/** the comment FFmpeg and flac keep a layout in that a FLAC's channel count does not say */
export const MASK_COMMENT = 'WAVEFORMATEXTENSIBLE_CHANNEL_MASK'
/** what a FLAC of three to eight channels says by its count (RFC 9639, 9.1.3) */
const FLAC_MASKS = [0, 0, 0, 0x7, 0x33, 0x37, 0x3f, 0x70f, 0x63f]
const flacChannels = (b: Uint8Array) => (ascii(b, 0) === 'fLaC' ? ((b[20]! >> 1) & 7) + 1 : 0)

/**
 * The mask of `b` for the WAV or FLAC `made` from it, 0 where it names none or has another
 * count of channels; `comment`: its MASK_COMMENT
 */
export function channelMask(b: Uint8Array, made: Uint8Array, comment: string): number {
  const count = flacChannels(made) || made[22]!
  if (flacChannels(b)) return flacChannels(b) === count ? Number(comment) || FLAC_MASKS[count]! : 0
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 12; count > 2 && ascii(b, 8) === 'WAVE' && at + 48 <= b.length;) {
    if (ascii(b, at) === 'fmt ')
      return view.getUint16(at + 8, true) === 0xfffe && view.getUint16(at + 10, true) === count
        ? view.getUint32(at + 28, true)
        : 0
    const size = view.getUint32(at + 4, true)
    at += 8 + size + (size & 1)
  }
  return 0
}

/** a WAV as our writers make it (`fmt ` first), its header WAVE_FORMAT_EXTENSIBLE */
export function withChannelMask(wav: Uint8Array, mask: number): Uint8Array {
  const rest = wav.subarray(20 + wav[16]!)
  const fmt = Uint8Array.of(40, 0, 0, 0, 0xfe, 0xff, ...wav.subarray(22, 36), 22, 0, wav[34]!, 0)
  // the sub-format GUID: the real format tag, then the same bytes for every one
  const guid = [wav[20]!, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]
  const speakers = Uint8Array.of(mask, mask >> 8, mask >> 16, mask >>> 24, ...guid)
  const file = concat([wav.subarray(0, 12), utf8('fmt '), fmt, speakers, rest])
  new DataView(file.buffer).setUint32(4, file.length - 8, true)
  return file
}
