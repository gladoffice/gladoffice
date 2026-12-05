// SPDX-License-Identifier: Apache-2.0
/**
 * A minimal M4A writer (ISO/IEC 14496-12 and -14): one AAC track, `moov` before `mdat`,
 * every packet in one chunk, and an edit list that skips the encoder's priming.
 */
interface Mp4Audio {
  packets: Uint8Array[]
  /** samples per packet (1024 for AAC-LC) */
  packetFrames: number
  sampleRate: number
  channels: number
  /** the AudioSpecificConfig */
  config: Uint8Array
  /** frames of priming at the start that the player skips */
  priming: number
  /** frames the listener hears */
  frames: number
  bitrate: number
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

function bytes(...parts: (Uint8Array | number[])[]): Uint8Array {
  return concat(parts)
}

/** `parts` one after another; an array, not arguments, so an hour of packets fits */
function concat(parts: readonly (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const u16 = (v: number) => [(v >>> 8) & 0xff, v & 0xff]
const u24 = (v: number) => [(v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]
const zeros = (n: number) => new Array<number>(n).fill(0)

function box(type: string, ...parts: (Uint8Array | number[])[]): Uint8Array {
  const body = bytes(...parts)
  return bytes(u32(8 + body.length), ascii(type), body)
}

/** a full box: version 0 and flags */
const full = (type: string, flags: number, ...parts: (Uint8Array | number[])[]) =>
  box(type, [0, ...u24(flags)], ...parts)

const MATRIX = [...u32(0x10000), ...zeros(12), ...u32(0x10000), ...zeros(12), ...u32(0x40000000)]

/** an MPEG-4 descriptor: tag, size, body */
const descriptor = (tag: number, ...parts: (Uint8Array | number[])[]) => {
  const body = bytes(...parts)
  return bytes([tag, body.length], body)
}

/** the AudioSpecificConfig of AAC-LC, when the encoder gave none */
export function aacConfigBytes(sampleRate: number, channels: number): Uint8Array {
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000]
  const index = Math.max(0, rates.indexOf(sampleRate))
  const v = (2 << 11) | (index << 7) | (channels << 3)
  return Uint8Array.of(v >> 8, v & 0xff)
}

export function muxM4a(audio: Mp4Audio): Uint8Array {
  const { packets, packetFrames, sampleRate, channels, config, priming, frames, bitrate } = audio
  const mediaDuration = packets.length * packetFrames
  const ftyp = box('ftyp', ascii('M4A '), u32(0), ascii('M4A isommp42'))
  const esds = full(
    'esds',
    0,
    descriptor(
      3,
      u16(1),
      [0],
      descriptor(4, [0x40, 0x15], u24(0), u32(bitrate), u32(bitrate), descriptor(5, config)),
      descriptor(6, [2]),
    ),
  )
  const mp4a = box(
    'mp4a',
    zeros(6),
    u16(1),
    zeros(8),
    u16(channels),
    u16(16),
    zeros(4),
    u32(sampleRate << 16),
    esds,
  )
  // each packet's size, big-endian 32-bit
  const sizes = new Uint8Array(packets.length * 4)
  const sizeView = new DataView(sizes.buffer)
  packets.forEach((p, i) => sizeView.setUint32(i * 4, p.length))
  const stbl = (offset: number) =>
    box(
      'stbl',
      full('stsd', 0, u32(1), mp4a),
      full('stts', 0, u32(1), u32(packets.length), u32(packetFrames)),
      full('stsc', 0, u32(1), u32(1), u32(packets.length), u32(1)),
      full('stsz', 0, u32(0), u32(packets.length), sizes),
      full('stco', 0, u32(1), u32(offset)),
    )
  const moov = (offset: number) =>
    box(
      'moov',
      full(
        'mvhd',
        0,
        zeros(8),
        u32(sampleRate),
        u32(frames),
        u32(0x10000),
        u16(0x100),
        zeros(10),
        MATRIX,
        zeros(24),
        u32(2),
      ),
      box(
        'trak',
        full(
          'tkhd',
          3,
          zeros(8),
          u32(1),
          zeros(4),
          u32(frames),
          zeros(8),
          u16(0),
          u16(0),
          u16(0x100),
          zeros(2),
          MATRIX,
          u32(0),
          u32(0),
        ),
        box('edts', full('elst', 0, u32(1), u32(frames), u32(priming), u32(0x10000))),
        box(
          'mdia',
          full('mdhd', 0, zeros(8), u32(sampleRate), u32(mediaDuration), u16(0x55c4), u16(0)),
          full('hdlr', 0, u32(0), ascii('soun'), zeros(12), ascii('SoundHandler'), [0]),
          box(
            'minf',
            full('smhd', 0, u16(0), u16(0)),
            box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            stbl(offset),
          ),
        ),
      ),
    )
  const size = moov(0).length
  const data = concat(packets)
  return bytes(ftyp, moov(ftyp.length + size + 8), u32(8 + data.length), ascii('mdat'), data)
}
