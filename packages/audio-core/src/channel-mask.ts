// SPDX-License-Identifier: Apache-2.0
/**
 * Which speaker each channel is for, as a WAV's channel mask (docs/format/gladaudio.md, One save
 * rule). DOM-free.
 */
import { MASK_COMMENT } from './speakers'
import { ascii, commentItem, concat, utf8 } from './tags'

/** what a FLAC of three to eight channels says by its count (RFC 9639, 9.1.3) */
const FLAC_MASKS = [0, 0, 0, 0x7, 0x33, 0x37, 0x3f, 0x70f, 0x63f]
const flacChannels = (b: Uint8Array) => (ascii(b, 0) === 'fLaC' ? ((b[20]! >> 1) & 7) + 1 : 0)

/** a WAV from its first chunk with this id on */
function wavChunk(b: Uint8Array, id: string): DataView | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 12; at + 8 <= b.length;) {
    if (ascii(b, at) === id) return new DataView(b.buffer, b.byteOffset + at, b.length - at)
    const size = view.getUint32(at + 4, true)
    at += 8 + size + (size & 1)
  }
  return undefined
}

/** a WAV's or a FLAC's length in frames, by its header */
export const soundFrames = (b: Uint8Array): number =>
  // a FLAC says it in 36 bits; no sound here needs the top four
  ascii(b, 0) === 'fLaC'
    ? new DataView(b.buffer, b.byteOffset).getUint32(22)
    : (wavChunk(b, 'data')?.getUint32(4, true) ?? 0) /
      (wavChunk(b, 'fmt ')?.getUint16(20, true) || 1)

/**
 * The mask of `b` for the WAV or FLAC `made` from it, 0 where it names none or has another
 * count of channels; `comment`: its MASK_COMMENT (speakers.ts)
 */
export function channelMask(b: Uint8Array, made: Uint8Array, comment: string): number {
  const count = flacChannels(made) || made[22]!
  if (flacChannels(b)) return flacChannels(b) === count ? Number(comment) || FLAC_MASKS[count]! : 0
  const fmt = count > 2 && ascii(b, 8) === 'WAVE' && wavChunk(b, 'fmt ')
  if (!fmt || fmt.byteLength < 32 || fmt.getUint16(8, true) !== 0xfffe) return 0
  return fmt.getUint16(10, true) === count ? fmt.getUint32(28, true) : 0
}

/** a FLAC's comment that names the speakers of this mask */
export const maskComment = (mask: number): Uint8Array =>
  commentItem(MASK_COMMENT, `0x${mask.toString(16).toUpperCase().padStart(4, '0')}`)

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
