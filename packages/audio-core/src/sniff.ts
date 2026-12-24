// SPDX-License-Identifier: Apache-2.0
/**
 * The sample rate a compressed file was made at, read from its header, so the browser's
 * decoder can be asked for that rate (docs/spec/audio.md, Document: the first file's rate).
 */
const MP3_RATES = [
  [11025, 12000, 8000], // MPEG 2.5
  [0, 0, 0],
  [22050, 24000, 16000], // MPEG 2
  [44100, 48000, 32000], // MPEG 1
]

/** an ADTS header's rates, by index */
const ADTS_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
]
const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG1_LAYER2_KBPS = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384]
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]

const text = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n))

/**
 * The rate, or undefined when the header says nothing we know. An AAC's of 24 kHz or less may
 * be the core's of an HE-AAC, half the rate it plays at, and decoding at it would lose the
 * treble: it is given only with `core`
 */
export function sniffRate(b: Uint8Array, core = false): number | undefined {
  const aac = (rate = 0) => (core || rate > 24000 ? rate || undefined : undefined)
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 32) return undefined
  if (text(b, 0, 4) === 'fLaC') return (b[18]! << 12) | (b[19]! << 4) | (b[20]! >> 4)
  if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WAVE') {
    for (let at = 12; at + 16 <= b.length; at += 8 + view.getUint32(at + 4, true))
      if (text(b, at, 4) === 'fmt ') return view.getUint32(at + 12, true)
    return undefined
  }
  if (text(b, 0, 4) === 'OggS') {
    const at = b.indexOf(0x76, 28) // the Vorbis id header: 0x01 'vorbis'
    if (text(b, 28, 8) === 'OpusHead') return 48000
    if (at > 0 && text(b, at, 6) === 'vorbis' && at + 15 < b.length)
      return view.getUint32(at + 11, true)
    return undefined
  }
  // MP4: the first audio sample entry carries the rate as 16.16
  for (const entry of ['mp4a', 'alac', 'Opus', 'fLaC']) {
    const at = indexOf(b, entry, 4)
    if (at > 0 && at + 30 < b.length && text(b, 4, 4) === 'ftyp') {
      const rate = view.getUint16(at + 28) || trackRate(b, at)
      return entry === 'mp4a' ? aac(rate) : rate
    }
  }
  // past an ID3v2 tag
  let at = 0
  if (text(b, 0, 3) === 'ID3') at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!)
  // AAC (ADTS) or MP3: the first frame that another of its kind, or the file's end, follows. A
  // recorded stream starts inside a frame, whose bytes can read as a header by chance
  for (const end = Math.min(b.length, at + 65536); at < end; at++) {
    const length = frameLength(b, at)
    const next = at + length
    if (!length || next > b.length) continue
    if (
      next < b.length &&
      (b[next] !== 0xff || b[next + 1] !== b[at + 1] || (b[next + 2]! ^ b[at + 2]!) & 0x0c)
    )
      continue
    return isAdts(b, at)
      ? aac(ADTS_RATES[(b[at + 2]! >> 2) & 15])
      : MP3_RATES[(b[at + 1]! >> 3) & 3]![(b[at + 2]! >> 2) & 3]
  }
  return undefined
}

/** AAC's frame header: MPEG audio's with the layer bits 0 */
const isAdts = (b: Uint8Array, at: number) => b[at] === 0xff && (b[at + 1]! & 0xf6) === 0xf0

/** the bytes of the AAC (ADTS) or MPEG layer II or III frame at `at`, 0 when none starts there */
function frameLength(b: Uint8Array, at: number): number {
  if (isAdts(b, at)) return ((b[at + 3]! & 3) << 11) | (b[at + 4]! << 3) | (b[at + 5]! >> 5)
  if (b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return 0
  const version = (b[at + 1]! >> 3) & 3
  const layer = 4 - ((b[at + 1]! >> 1) & 3)
  const rate = MP3_RATES[version]![(b[at + 2]! >> 2) & 3]
  const table = version !== 3 ? MPEG2_KBPS : layer === 2 ? MPEG1_LAYER2_KBPS : MPEG1_KBPS
  const kbps = table[b[at + 2]! >> 4]
  if (!rate || !kbps || (layer !== 2 && layer !== 3)) return 0
  const perKbit = version === 3 || layer === 2 ? 144 : 72
  return Math.floor((perKbit * kbps * 1000) / rate) + ((b[at + 2]! >> 1) & 1)
}

/**
 * an MP4's rate above the 65,535 Hz its sample entry at `entry` can hold (written as 0): the
 * units a second of the media header (`mdhd`) before it, which for sound are samples
 */
function trackRate(b: Uint8Array, entry: number): number | undefined {
  let at = -1
  for (let i = indexOf(b, 'mdhd', 8); i > 0 && i < entry; i = indexOf(b, 'mdhd', i + 4)) at = i
  if (at < 0) return undefined
  // version 1 has 64-bit times before it
  const rate = new DataView(b.buffer, b.byteOffset).getUint32(at + (b[at + 4] ? 24 : 16))
  return rate > 65535 && rate <= 192000 ? rate : undefined
}

function indexOf(b: Uint8Array, s: string, from: number): number {
  const first = s.charCodeAt(0)
  for (let i = b.indexOf(first, from); i >= 0 && i + 4 <= b.length; i = b.indexOf(first, i + 1))
    if (text(b, i, 4) === s) return i
  return -1
}

/**
 * The bit depth the file stores, from its header (FLAC STREAMINFO, the WAV `fmt `
 * chunk): the browser's decoder gives floats whatever the depth. 24 for more than 16.
 */
export function sniffBits(b: Uint8Array): 16 | 24 | undefined {
  if (b.length < 32) return undefined
  let bits: number | undefined
  if (text(b, 0, 4) === 'fLaC') bits = (((b[20]! & 1) << 4) | (b[21]! >> 4)) + 1
  else if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WAVE') {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    for (let at = 12; at + 24 <= b.length; at += 8 + view.getUint32(at + 4, true))
      if (text(b, at, 4) === 'fmt ') {
        bits = view.getUint16(at + 22, true)
        break
      }
  }
  return bits === undefined ? undefined : bits > 16 ? 24 : 16
}

const OGG_CODECS: [string, string][] = [
  ['OpusHead', 'Opus'],
  ['\x01vorbis', 'Vorbis'],
  ['\x7fFLAC', 'FLAC'],
  ['Speex   ', 'Speex'],
]
const MP4_CODECS: Record<string, string> = { mp4a: 'AAC', alac: 'ALAC', fLaC: 'FLAC', Opus: 'Opus' }

/**
 * The codec inside an Ogg (its first packet, the identification header) or an MP4 (the
 * first audio sample entry), or undefined for other files.
 */
export function sniffCodec(b: Uint8Array): string | undefined {
  if (b.length < 28) return undefined
  if (text(b, 0, 4) === 'OggS') {
    const at = 27 + b[26]!
    return OGG_CODECS.find(([magic]) => text(b, at, magic.length) === magic)?.[1]
  }
  if (text(b, 4, 4) !== 'ftyp') return undefined
  for (let at = indexOf(b, 'stsd', 8); at > 0; at = indexOf(b, 'stsd', at + 4)) {
    const codec = MP4_CODECS[text(b, at + 16, 4)]
    if (codec === 'AAC') return mp4aCodec(b, at + 12)
    if (codec) return codec
  }
  return undefined
}

/**
 * An `mp4a` sample entry's codec by its `esds` (ISO 14496-1, ES_Descriptor and
 * DecoderConfigDescriptor): objectTypeIndication 0x40 is AAC, 0x69 and 0x6B MP3; any other,
 * or no readable `esds`, names the object type, never AAC (review r12: MP3 in MP4 is `mp4a`)
 */
function mp4aCodec(b: Uint8Array, entry: number): string {
  const unknown = 'MPEG-4 audio of an unknown object type'
  if (entry + 8 > b.length) return unknown
  const end = Math.min(
    b.length,
    entry + new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(entry),
  )
  const esds = indexOf(b, 'esds', entry + 8)
  if (esds < 0 || esds + 8 > end) return unknown
  let at = esds + 8
  // a descriptor's tag, then its length in one to four bytes, 7 bits each
  const descriptor = (tag: number) => {
    if (b[at] !== tag) return false
    at++
    for (let i = 0; i < 4 && at < end; i++) if (!(b[at++]! & 0x80)) break
    return true
  }
  if (!descriptor(3)) return unknown
  at += 2
  const flags = b[at++] ?? 0
  if (flags & 0x80) at += 2
  if (flags & 0x40) at += 1 + (b[at] ?? 0)
  if (flags & 0x20) at += 2
  if (!descriptor(4) || at >= end) return unknown
  const type = b[at]!
  return type === 0x40
    ? 'AAC'
    : type === 0x69 || type === 0x6b
      ? 'MP3'
      : `MPEG-4 audio of object type 0x${type.toString(16)}`
}

/** an MP3's first frame: where it starts, its version and where a Xing/Info tag would be */
function firstFrame(b: Uint8Array) {
  let at = 0
  if (text(b, 0, 3) === 'ID3') at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!)
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return undefined
  const version = (b[at + 1]! >> 3) & 3 // 3 MPEG 1, 2 MPEG 2, 0 MPEG 2.5
  if (((b[at + 1]! >> 1) & 3) !== 1 || version === 1) return undefined // Layer III only
  const mono = b[at + 3]! >> 6 === 3
  const side = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17
  return { at, version, tag: at + 4 + side }
}

/**
 * An MP3's bitrate in kbit/s, for an encode back into it (docs/spec/audio.md, Bitrate): a
 * file's average from its Xing tag's frame and byte counts, else its first audio
 * frame's (the one after an Info tag's frame, which is no audio), snapped to the nearest
 * rate of the file's own MPEG version, which an encode back into it keeps
 */
export function mp3Kbps(b: Uint8Array): number | undefined {
  const kbps = fileKbps(b)
  if (!kbps) return undefined
  const table = firstFrame(b)!.version === 3 ? MPEG1_KBPS : MPEG2_KBPS
  return table.slice(1).reduce((best, k) => (Math.abs(k - kbps) < Math.abs(best - kbps) ? k : best))
}

function fileKbps(b: Uint8Array): number | undefined {
  const frame = firstFrame(b)
  if (!frame) return undefined
  const { at, version, tag } = frame
  const rate = MP3_RATES[version]![(b[at + 2]! >> 2) & 3]
  const kbpsAt = (i: number) =>
    (version === 3 ? MPEG1_KBPS : MPEG2_KBPS)[(b[i + 2] ?? 0) >> 4] || undefined
  const kbps = kbpsAt(at)
  if (!rate || !kbps) return kbps
  const kind = text(b, tag, 4)
  // the tag's own frame: no audio, and often at another bitrate
  const length = frameLength(b, at)
  if (kind === 'Xing' && tag + 16 <= b.length) {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const frames = view.getUint32(tag + 8)
    if ((view.getUint32(tag + 4) & 3) === 3 && frames) {
      const seconds = (frames * (version === 3 ? 1152 : 576)) / rate
      // the tag counts its own frame's bytes, but not the frame
      return Math.round(((view.getUint32(tag + 12) - length) * 8) / seconds / 1000)
    }
  }
  if (kind === 'Info' && b[at + length] === 0xff && b[at + length + 1] === b[at + 1])
    return kbpsAt(at + length)
  return kbps
}

interface MP3Gapless {
  total: number
  skip: number
  keep: number
}

/**
 * An MP3's gapless information from its Xing/Info and LAME tags: `total` samples in its
 * frames, of which the `keep` from `skip` on are the sound (the encoder's delay plus the
 * decoder's 529 samples before, the padding after, as FFmpeg reads them). Chromium's and
 * Firefox's decoders trim these; WebKit's gives every frame (docs/spec/audio.md, Formats).
 */
export function mp3Gapless(b: Uint8Array): MP3Gapless | undefined {
  const frame = firstFrame(b)
  if (!frame) return undefined
  const { version, tag } = frame
  if (!['Xing', 'Info'].includes(text(b, tag, 4))) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const flags = view.getUint32(tag + 4)
  if (!(flags & 1)) return undefined
  const frames = view.getUint32(tag + 8)
  const lame = tag + 8 + 4 * [1, 2, 8].filter((f) => flags & f).length + (flags & 4 ? 100 : 0)
  if (lame + 24 > b.length || !/^(LAME|Lavc|Lavf)/.test(text(b, lame, 4))) return undefined
  const delay = (b[lame + 21]! << 4) | (b[lame + 22]! >> 4)
  const padding = ((b[lame + 22]! & 0x0f) << 8) | b[lame + 23]!
  const frameSamples = version === 3 ? 1152 : 576
  const total = frames * frameSamples
  const keep = total - delay - padding
  return keep > 0 ? { total, skip: delay + 529, keep } : undefined
}

/**
 * The samples to keep, `[start, end)`, of an MP3 the browser decoded to `length` samples, or
 * undefined when the decoder trimmed it itself. Only a buffer of exactly every frame is
 * untrimmed (WebKit's): Chromium and Firefox give `keep` for a LAME file, but for a remux
 * out of MP4 (Lavf tag, padding 0) Chromium gives `keep - 529` and Firefox `total - 529`,
 * and any nearness rule would cut those twice and lose real sound at the start.
 */
export function mp3Trim(length: number, gapless: MP3Gapless): [number, number] | undefined {
  if (length !== gapless.total) return undefined
  return [gapless.skip, Math.min(length, gapless.skip + gapless.keep)]
}
