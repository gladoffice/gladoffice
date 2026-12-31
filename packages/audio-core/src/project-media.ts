// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladaudio`'s sounds (docs/format/gladaudio.md, Media): which format a file's bytes are,
 * how many frames a WAV or FLAC header promises before it is decoded (Security, Sizes before
 * decoding), and the bytes of a render source: a 24-bit FLAC, or a float WAV when a sample
 * lies beyond ±1. DOM-free.
 */
import { sha256Hex } from '@gladoffice/platform/sha256'
import { maskComment, withChannelMask } from './channel-mask'
import { streamInfo } from './flac-decode'
import type { Channels } from './model'
import type { MediaExt } from './project-fields'
import { isGladsoundBytes, isScoreBytes } from './score-bytes'
import { speakersOf } from './speakers'
import { withTags } from './tags'
import { isWav } from './wav'

/**
 * 32-bit float WAV (WAVE_FORMAT_IEEE_FLOAT, with its `fact` chunk): samples beyond ±1 kept,
 * for a render source that has them (docs/format/gladaudio.md, Media) and a 32-bit float WAV
 * saved back in its own encoding (One save rule). Here, not in `wav.ts`, so the editor's
 * first open does not carry it.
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

const tag = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** the bytes after an ID3v2 tag (which MP3, and some FLAC and AAC files, start with) */
function afterId3(b: Uint8Array): Uint8Array {
  if (tag(b, 0, 3) !== 'ID3' || b.length < 10) return b
  const size =
    ((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f)
  const footer = b[5]! & 0x10 ? 10 : 0
  return b.subarray(Math.min(b.length, 10 + size + footer))
}

/** the extension a sound file's bytes are, by its first bytes, or undefined */
export function mediaExtOf(b: Uint8Array): MediaExt | undefined {
  if (b.length < 12) return undefined
  if (isWav(b)) return 'wav'
  const head = tag(b, 0)
  if (head === 'OggS') return tag(b, 28, 8) === 'OpusHead' ? 'opus' : 'ogg'
  if (tag(b, 4) === 'ftyp') return 'm4a'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'weba'
  // an ID3 tag says nothing of the format behind it
  const body = afterId3(b)
  if (tag(body, 0) === 'fLaC') return 'flac'
  if (body[0] === 0xff && (body[1]! & 0xe0) === 0xe0) return (body[1]! & 0x06) === 0 ? 'aac' : 'mp3'
  if (body !== b) return 'mp3'
  if (isGladsoundBytes(b)) return 'gladsound'
  return isScoreBytes(b) ? 'gladmusic' : undefined
}

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const VIDE = ascii('vide')
const HDLR = ascii('hdlr')
const V_CODEC = ascii('V_')

/** where `needle` first occurs in `b`, from `from`, or -1 */
function find(b: Uint8Array, needle: number[], from = 0, to = b.length): number {
  outer: for (let i = from; i + needle.length <= to; i++) {
    for (let k = 0; k < needle.length; k++) if (b[i + k] !== needle[k]) continue outer
    return i
  }
  return -1
}

/** an MP4's `moov` box, walked to by the sizes of the top-level boxes, or undefined */
function movieBox(b: Uint8Array): Uint8Array | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 0; at + 8 <= b.length;) {
    let size = view.getUint32(at)
    let head = 8
    if (size === 1) {
      if (at + 16 > b.length) return undefined
      size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12)
      head = 16
    } else if (size === 0) size = b.length - at
    if (size < head) return undefined
    if (tag(b, at + 4) === 'moov') return b.subarray(at, Math.min(b.length, at + size))
    at += size
  }
  return undefined
}

/** an EBML variable-length number at `at`: its value (-1 when unknown) and its width */
function vint(b: Uint8Array, at: number, keepMarker: boolean): [number, number] | undefined {
  const first = b[at]
  if (first === undefined || first === 0) return undefined
  const width = Math.clz32(first) - 23
  if (at + width > b.length) return undefined
  let value = keepMarker ? first : first & (0xff >> width)
  let ones = value === 0xff >> width
  for (let i = 1; i < width; i++) {
    value = value * 256 + b[at + i]!
    ones &&= b[at + i] === 0xff
  }
  return [!keepMarker && ones ? -1 : value, width]
}

const SEGMENT = 0x18538067
const TRACKS = 0x1654ae6b
const CLUSTER = 0x1f43b675
const TRACK_ENTRY = 0xae
const TRACK_TYPE = 0x83
const CODEC_ID = 0x86

/**
 * The elements of b[from, to) as [id, body start, body end], each skipped by its declared size
 * (never read); `undefined` ends the walk where an element is damaged, cut short or of unknown
 * size, but for a Segment's (it runs to `to`) and a Cluster's (it ends where the next element
 * of four id bytes starts, as every Segment-level one is and no Cluster child is).
 */
function* elements(
  b: Uint8Array,
  from: number,
  to: number,
): Generator<[number, number, number] | undefined> {
  for (let at = from; at < to;) {
    const id = vint(b, at, true)
    const size = id && vint(b, at + id[1], false)
    if (!id || !size) return yield undefined
    const body = at + id[1] + size[1]
    const end =
      size[0] >= 0
        ? body + size[0]
        : id[0] === SEGMENT
          ? to
          : id[0] === CLUSTER
            ? clusterEnd(b, body, to)
            : -1
    if (end < 0 || end > to) return yield undefined
    yield [id[0], body, end]
    at = end
  }
}

/** where a Cluster of unknown size ends: at the next element of four id bytes, or `to` */
function clusterEnd(b: Uint8Array, from: number, to: number): number {
  for (let at = from; at < to;) {
    const id = vint(b, at, true)
    if (id?.[1] === 4) return at
    const size = id && vint(b, at + id[1], false)
    if (!id || !size || size[0] < 0) return -1
    at += id[1] + size[1] + size[0]
    if (at > to) return -1
  }
  return to
}

/** whether a Tracks element names a video track; undefined when it is damaged */
function tracksHaveVideo(b: Uint8Array, from: number, to: number): boolean | undefined {
  for (const entry of elements(b, from, to)) {
    if (!entry) return undefined
    if (entry[0] !== TRACK_ENTRY) continue
    for (const field of elements(b, entry[1], entry[2])) {
      if (!field) return undefined
      if (
        field[0] === TRACK_TYPE &&
        b.subarray(field[1], field[2]).reduce((v, x) => v * 256 + x, 0) === 1
      )
        return true
      if (field[0] === CODEC_ID && V_CODEC.every((c, k) => b[field[1] + k] === c)) return true
    }
  }
  return false
}

/**
 * Whether a Matroska or WebM file's Tracks name a video track (TrackType 1, or a `V_` codec),
 * found by the element tree however much precedes them. A video track found decides at once;
 * no video is proven only by a walk of the whole file: undefined when the tree is damaged or cut
 * short, when a Cluster comes before Tracks, or when the file holds a second Segment or a second
 * Tracks, whose tracks may be another's (RFC 9559 allows several Segments in one file).
 */
function webmHasVideo(b: Uint8Array): boolean | undefined {
  let video: boolean | undefined
  let segments = 0
  for (const top of elements(b, 0, b.length)) {
    if (!top) return undefined
    if (top[0] !== SEGMENT) continue
    if (++segments > 1) return undefined
    for (const child of elements(b, top[1], top[2])) {
      // a Segment inside one of unknown size is the next Segment of the file
      if (!child || child[0] === SEGMENT) return undefined
      if (child[0] === CLUSTER && video === undefined) return undefined
      if (child[0] !== TRACKS) continue
      if (video !== undefined) return undefined
      video = tracksHaveVideo(b, child[1], child[2])
      if (video !== false) return video
    }
  }
  return video
}

/**
 * Whether a Matroska or WebM file is proven audio-only: its element tree leads to Tracks and
 * they name no video track. A damaged tree, or a Cluster first, proves nothing.
 */
function matroskaAudioOnly(b: Uint8Array): boolean {
  return mediaExtOf(b) === 'weba' && webmHasVideo(b) === false
}

/**
 * Whether a file holds no pictures, so a project may keep it as it is: a Matroska or WebM file
 * only when its Tracks prove it audio-only, any other file when it is not a video.
 */
export const keepsNoPictures = (b: Uint8Array): boolean =>
  mediaExtOf(b) === 'weba' ? matroskaAudioOnly(b) : !isVideoBytes(b)

/**
 * A video file (docs/format/gladaudio.md, Media): an MP4 or QuickTime file with a video
 * track (a `hdlr` of type `vide`), or a Matroska or WebM file with a video track. A project
 * stores only the sound of one, as a render source.
 */
export function isVideoBytes(b: Uint8Array): boolean {
  if (tag(b, 4) === 'ftyp') {
    // the movie box, found by the top-level boxes' sizes wherever it sits; the whole file
    // when they do not lead to one
    const part = movieBox(b) ?? b
    for (let at = find(part, HDLR); at >= 0; at = find(part, HDLR, at + 4))
      if (VIDE.every((c, k) => part[at + 12 + k] === c)) return true
    return false
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    // the Tracks decide, never the DocType: an audio-only Matroska file is a sound
    const tree = webmHasVideo(b)
    if (tree !== undefined) return tree
    // a tree that does not lead to Tracks: the codec names (CodecID, element 0x86) of the
    // first MiB, V_VP8, V_VP9, V_AV1…
    const end = Math.min(b.length, 1 << 20)
    for (let at = find(b, V_CODEC, 2, end); at >= 0; at = find(b, V_CODEC, at + 1, end))
      if (b[at - 2] === 0x86 && b[at - 1]! & 0x80) return true
  }
  return false
}

/**
 * The first 16 hex digits of a sound's SHA-256, its entry name: Web Crypto, which hashes off
 * the page's thread, where there is one; else the shared pure-JS hash.
 */
export async function mediaHash(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return sha256Hex(bytes).slice(0, 16)
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
  let hex = ''
  for (let i = 0; i < 8; i++) hex += digest[i]!.toString(16).padStart(2, '0')
  return hex
}

/** an entry's extension and the bytes agree (`ogg` and `opus` are both Ogg) */
export function extensionAgrees(ext: string, bytes: Uint8Array): boolean {
  const sniffed = mediaExtOf(bytes)
  if (ext === 'ogg' || ext === 'opus') return sniffed === 'ogg' || sniffed === 'opus'
  return sniffed === ext
}

/**
 * The frames and channels a WAV or FLAC header promises, or undefined for other formats; for
 * a WAV also whether audio-core's reader (`readWav`) takes its encoding (PCM of 8 to 32 bits,
 * 32 or 64-bit float), read from the header alone.
 */
export function headerFrames(
  b: Uint8Array,
): { frames: number; channels: number; readable?: boolean } | undefined {
  if (tag(b, 0) === 'fLaC') {
    const info = streamInfo(b)
    return { frames: info.total, channels: info.channels }
  }
  if (!isWav(b)) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let channels = 0
  let align = 0
  let format = 0
  let bits = 0
  for (let at = 12; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true)
    if (tag(b, at) === 'fmt ' && at + 24 <= b.length) {
      format = view.getUint16(at + 8, true)
      channels = view.getUint16(at + 10, true)
      align = view.getUint16(at + 20, true)
      bits = view.getUint16(at + 22, true)
      if (format === 0xfffe && size >= 40 && at + 34 <= b.length)
        format = view.getUint16(at + 32, true)
    } else if (tag(b, at) === 'data') {
      const width = bits / 8
      const readable =
        (format === 1 || (format === 3 && (bits === 32 || bits === 64))) &&
        [1, 2, 3, 4, 8].includes(width) &&
        channels > 0 &&
        align >= width * channels
      return {
        frames: align ? Math.floor(Math.min(size, b.length - at - 8) / align) : 0,
        channels,
        readable,
      }
    }
    at += 8 + size + (size % 2)
  }
  return { frames: 0, channels, readable: false }
}

/**
 * a render source's file: 24-bit FLAC, or 32-bit float WAV when a sample passes ±1, with the
 * speakers noted for its channels
 */
export async function renderSourceBytes(channels: Channels, rate: number): Promise<Uint8Array> {
  const over = channels.some((c) => c.some((v) => v > 1 || v < -1))
  const mask = speakersOf(channels)
  if (over) {
    const wav = writeFloatWav(channels, rate)
    return mask ? withChannelMask(wav, mask) : wav
  }
  const flac = (await import('./flac')).encodeFlacFile(channels, rate, 24)
  return mask ? withTags(flac, undefined, { items: [maskComment(mask)] }) : flac
}
