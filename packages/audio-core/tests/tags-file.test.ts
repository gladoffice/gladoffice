// SPDX-License-Identifier: Apache-2.0
// A sound file's own tags (docs/format/gladaudio.md, The project's tags): read back into
// `meta` when the file opens, strictly, or reported unreadable; rewritten in place by an
// Info-only save only in a WAV or a FLAC, byte for byte, else refused.
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { readFlac } from '../src/flac-decode'
import { muxOpus, oggCrc, oggPages } from '../src/encoders/ogg-mux'
import { withTags } from '../src/tags'
import { readSoundTags, retagSound, soundInfo } from '../src/tags-file'
import {
  heldAuthors,
  fitFields,
  inPlaceWriterOf,
  InfoNotWritten,
  planSave,
  soundEncoding,
  soundKind,
  unfit,
  unheld,
  SOUND_INFO_FIELDS,
  takesExtension,
  writerOf,
  writeSoundInfo,
  type EncodingId,
} from '../src/sound-write'
import { writeFloatWav } from '../src/project-media'
import type { ProjectMeta } from '../src/project-meta'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'
import { sine } from './helpers'

const ENCODED = { keep: false, toSource: false }
const SOURCE = { keep: true, toSource: true }
const COPY = { keep: true, toSource: false }

const FULL = {
  title: 'Song',
  description: 'A song',
  keywords: ['folk', 'live'],
  authors: [
    { name: 'Cy', role: 'composer' },
    { name: 'Di', role: 'lyricist' },
    { name: 'Ana', role: 'artist' },
  ],
  license: 'CC0-1.0',
  language: ['de', 'en'],
  album: 'Live',
  date: '1999',
}
const tone = [sine(440, 0.05, 8000, 0.3)]
const latin = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const enc = (s: string) => new TextEncoder().encode(s)
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const le32 = (n: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n, true)
  return b
}
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0
const chunk = (id: string, body: Uint8Array) =>
  cat(enc(id), le32(body.length), body, new Uint8Array(body.length % 2))
const riff = (...chunks: Uint8Array[]) => {
  const body = cat(enc('WAVE'), ...chunks)
  return cat(enc('RIFF'), le32(body.length), body)
}

/** a 32-bit float WAV, mono at 8 kHz, with a sample past ±1 */
function floatWav(samples: number[], ...more: Uint8Array[]): Uint8Array {
  const fmt = new Uint8Array(16)
  const v = new DataView(fmt.buffer)
  v.setUint16(0, 3, true)
  v.setUint16(2, 1, true)
  v.setUint32(4, 8000, true)
  v.setUint32(8, 32000, true)
  v.setUint16(12, 4, true)
  v.setUint16(14, 32, true)
  const data = new Uint8Array(Float32Array.from(samples).buffer)
  return riff(chunk('fmt ', fmt), chunk('data', data), ...more)
}
const info = (...items: [string, string][]) =>
  chunk(
    'LIST',
    cat(enc('INFO'), ...items.map(([id, s]) => chunk(id, cat(enc(s), Uint8Array.of(0))))),
  )

/** the bytes of the tags read, or the reason they are unreadable */
const meta = (bytes: Uint8Array) => {
  const read = readSoundTags(bytes)
  return read.unreadable === undefined ? read.meta : `unreadable: ${read.unreadable}`
}
/** the retagged file, or why it is refused */
const retag = (bytes: Uint8Array, tags: Parameters<typeof retagSound>[1]) => {
  const out = retagSound(bytes, tags)
  return 'bytes' in out ? out.bytes : out.refused
}
const retagged = (bytes: Uint8Array, tags: Parameters<typeof retagSound>[1]) => {
  const out = retagSound(bytes, tags)
  if (!('bytes' in out)) throw new Error(out.refused)
  return out.bytes
}

// ── FLAC ──
const u24 = (n: number) => Uint8Array.of(n >> 16, (n >> 8) & 0xff, n & 0xff)
const plainFlac = encodeFlacFile(tone, 8000, 16)
/** where the encoder's audio frames start */
const audioAt = (flac: Uint8Array) => {
  let at = 4
  for (;;) {
    const head = flac[at]!
    at += 4 + ((flac[at + 1]! << 16) | (flac[at + 2]! << 8) | flac[at + 3]!)
    if (head & 0x80) return at
  }
}
/** the encoder's FLAC with these metadata blocks after its STREAMINFO */
function flacWith(...blocks: [type: number, body: Uint8Array][]): Uint8Array {
  const all: [number, Uint8Array][] = [[0, plainFlac.subarray(8, 42)], ...blocks]
  return cat(
    enc('fLaC'),
    ...all.map(([type, body], i) =>
      cat(Uint8Array.of(type | (i === all.length - 1 ? 0x80 : 0)), u24(body.length), body),
    ),
    plainFlac.subarray(audioAt(plainFlac)),
  )
}
/** a Vorbis comment structure: the vendor, then the items */
const comments = (vendor: string, ...items: Uint8Array[]) => commentArray(vendor, items)
function commentArray(vendor: string, items: Uint8Array[]): Uint8Array {
  const parts: Uint8Array[] = [le32(enc(vendor).length), enc(vendor), le32(items.length)]
  for (const item of items) parts.push(le32(item.length), item)
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ── ID3 ──
const syncsafe = (n: number) =>
  Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff)
/** an ID3v2.3 tag (plain frame sizes), padding after the frames */
function id3v23(frames: [string, Uint8Array][], flags = 0): Uint8Array {
  const body = cat(
    ...frames.map(([id, data]) => cat(enc(id), be32(data.length), Uint8Array.of(0, 0), data)),
    new Uint8Array(20),
  )
  return cat(enc('ID3'), Uint8Array.of(3, 0, flags), syncsafe(body.length), body)
}
const latin1Text = (s: string) => Uint8Array.of(0, ...enc(s))
const utf16 = (s: string) => {
  const out = new Uint8Array(3 + s.length * 2)
  out.set([1, 0xff, 0xfe])
  for (let i = 0; i < s.length; i++)
    new DataView(out.buffer).setUint16(3 + i * 2, s.charCodeAt(i), true)
  return out
}
const frames = Uint8Array.of(0xff, 0xfb, 0x90, 0x64, ...Array.from({ length: 60 }, (_, i) => i))
const opus = () => muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1)

// ── encodings without a writer (review r11) ──
/** a mono 8 kHz WAV of this coding (1 PCM, 3 float) and depth, with these sample bytes */
function wavOf(format: number, bits: number, data: Uint8Array): Uint8Array {
  const fmt = new Uint8Array(16)
  const v = new DataView(fmt.buffer)
  v.setUint16(0, format, true)
  v.setUint16(2, 1, true)
  v.setUint32(4, 8000, true)
  v.setUint32(8, 8000 * (bits / 8), true)
  v.setUint16(12, bits / 8, true)
  v.setUint16(14, bits, true)
  return riff(chunk('fmt ', fmt), chunk('data', data))
}
const pcm8 = wavOf(1, 8, Uint8Array.of(128, 200, 50, 128))
const float64 = wavOf(3, 64, new Uint8Array(Float64Array.of(1.0000000009313226, -0.5).buffer))
/** a FLAC CRC (RFC 9639, 9.1.8 and 9.3): MSB first, init 0, of this polynomial and width */
const flacCrc = (bytes: Uint8Array, poly: number, width: 8 | 16) => {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << (width - 8)
    for (let i = 0; i < 8; i++)
      crc = crc & (1 << (width - 1)) ? ((crc << 1) ^ poly) & ((1 << width) - 1) : crc << 1
  }
  return crc
}
/**
 * a real 8-bit mono FLAC at 8 kHz (review r12 P3): STREAMINFO saying 8 bits, PADDING, and one
 * frame of 16 VERBATIM 8-bit samples with its CRC-8 and CRC-16, every frame header saying 8 bits
 */
const flac8 = (() => {
  const samples = Int8Array.from({ length: 16 }, (_, i) => Math.round(90 * Math.sin(i)))
  const info = new Uint8Array(34)
  info.set([0, 16, 0, 16], 0)
  // rate 20 bits, channels - 1 in 3, bits - 1 in 5, total samples in 36
  const packed = (8000n << 44n) | (0n << 41n) | (7n << 36n) | 16n
  for (let i = 0; i < 8; i++) info[10 + i] = Number((packed >> BigInt(56 - 8 * i)) & 0xffn)
  const head = Uint8Array.of(0xff, 0xf8, 0x64, 0x02, 0x00, 0x0f)
  const framed = cat(head, Uint8Array.of(flacCrc(head, 0x07, 8)), Uint8Array.of(0x02))
  const body = cat(framed, new Uint8Array(samples.buffer))
  const crc = flacCrc(body, 0x8005, 16)
  return cat(
    enc('fLaC'),
    Uint8Array.of(0, 0, 0, 34),
    info,
    Uint8Array.of(0x81, 0, 1, 0),
    new Uint8Array(256),
    body,
    Uint8Array.of(crc >> 8, crc & 0xff),
  )
})()
/**
 * an MP4 whose first audio sample entry is this codec ('mp4a', 'alac'), an mp4a with an esds
 * of this objectTypeIndication (0x40 AAC, 0x6B MP3)
 */
const mp4 = (codec: string, type = 0x40) =>
  cat(
    be32(16),
    enc('ftypM4A '),
    be32(0),
    be32(0x60),
    enc('stsd'),
    new Uint8Array(8),
    be32(0x50),
    enc(codec),
    new Uint8Array(28),
    be32(0x20),
    enc('esds'),
    new Uint8Array(4),
    Uint8Array.of(3, 0x80, 0x80, 0x80, 0x14, 0, 1, 0, 4, 0x80, 0x80, 0x80, 0x0c, type),
    new Uint8Array(20),
  )
/** an MPEG-1 Layer II frame header (layer bits 10) */
const mp2 = Uint8Array.of(0xff, 0xfd, 0xe0, 0xc4, ...new Uint8Array(60))

describe("a sound file's own tags", () => {
  it('readSoundTags reads back what each format was tagged with, roles from the tags', () => {
    // WAV has no composer or lyricist tag: the artist tag falls back to the artists
    expect(meta(withTags(writeWav(tone, 8000), FULL))).toEqual({
      title: 'Song',
      description: 'A song',
      keywords: ['folk', 'live'],
      authors: [{ name: 'Ana', role: 'artist' }],
      license: 'CC0-1.0',
      album: 'Live',
      date: '1999',
    })
    // the authors in the order of their tags: the artist tag first
    const { keywords: _, ...tagged } = FULL
    const rest = { ...tagged, authors: [FULL.authors[2]!, FULL.authors[0]!, FULL.authors[1]!] }
    expect(meta(withTags(encodeFlacFile(tone, 8000, 16), FULL))).toEqual(rest)
    expect(meta(withTags(opus(), FULL))).toEqual(rest)
    const { language: __, ...mp3 } = rest
    expect(meta(withTags(frames, FULL))).toEqual(mp3)
    // a name two tags give is one author, the composer before the artist
    const both = { authors: [{ name: 'Cy', role: 'composer' }, { name: 'Bo' }] }
    expect(readSoundTags(withTags(frames, both)).meta?.authors).toEqual([
      { name: 'Cy', role: 'composer' },
      { name: 'Bo', role: 'artist' },
    ])
    // other terms than an SPDX expression are the license text
    expect(meta(withTags(writeWav(tone, 8000), { licenseText: 'Ask first' }))).toEqual({
      licenseText: 'Ask first',
    })
    // no tags
    expect(meta(writeWav(tone, 8000))).toEqual({})
    expect(meta(frames)).toEqual({})
  })

  it('readSoundTags reads ID3v2.3 UTF-16 frames, its date and time frames as one date, and leaves out what a field cannot hold', () => {
    const mp3 = cat(
      id3v23([
        ['TIT2', utf16('Night')],
        ['TPE1', utf16('Ana; Bo')],
        ['TYER', latin1Text('1999')],
        ['TDAT', latin1Text('2412')],
        ['TIME', latin1Text('1830')],
        ['TALB', latin1Text('Side\u0001B')],
      ]),
      frames,
    )
    expect(meta(mp3)).toEqual({
      title: 'Night',
      authors: [
        { name: 'Ana', role: 'artist' },
        { name: 'Bo', role: 'artist' },
      ],
      album: 'SideB',
      date: '1999-12-24T18:30',
    })
  })

  it('readSoundTags reports tags it cannot read with certainty as unreadable, never as none', () => {
    // review r5 P1: an ID3 size byte with its high bit set is no synchsafe size
    const bad = id3v23([['TIT2', latin1Text('x')]])
    bad[9] = 0x80
    expect(meta(cat(bad, frames))).toMatch(/^unreadable: .*synchsafe/)
    // unsynchronisation, an extended header, ID3v2.2
    expect(meta(cat(id3v23([['TIT2', utf16('x')]], 0x80), frames))).toMatch(/unsynchronisation/)
    expect(meta(cat(id3v23([['TIT2', utf16('x')]], 0x40), frames))).toMatch(/extended header/)
    const v22 = id3v23([])
    v22[3] = 2
    expect(meta(cat(v22, frames))).toMatch(/^unreadable/)
    // a frame of ours with a data-length indicator (ID3v2.4), bytes after the frames
    const v24 = cat(
      enc('ID3'),
      Uint8Array.of(4, 0, 0),
      syncsafe(15),
      enc('TALB'),
      syncsafe(5),
      Uint8Array.of(0, 1),
      Uint8Array.of(0, 0, 0, 1, 0x41),
    )
    expect(meta(cat(v24, frames))).toMatch(/TALB/)
    const junk = id3v23([['TIT2', latin1Text('x')]])
    junk[junk.length - 3] = 7
    expect(meta(cat(junk, frames))).toMatch(/^unreadable/)
    // an ID3v1 or APE tag at the end of an MP3 without ID3v2: not read
    const v1 = cat(frames, enc('TAG'), new Uint8Array(125))
    expect(meta(v1)).toMatch(/ID3v1/)
    // review r5: a damaged WAV LIST INFO (an item without its size), two of them
    const damaged = floatWav([0.5], chunk('LIST', cat(enc('INFO'), enc('ISFT'))))
    expect(meta(damaged)).toMatch(/^unreadable: .*LIST INFO/)
    expect(meta(floatWav([0.5], info(['INAM', 'A']), info(['IART', 'B'])))).toMatch(/two LIST/)
    // FLAC: two VORBIS_COMMENT blocks, a comment without "=", bytes after the comments
    const one = comments('x', enc('TITLE=A'))
    expect(meta(flacWith([4, one], [4, one]))).toMatch(/two VORBIS_COMMENT/)
    expect(meta(flacWith([4, comments('x', enc('TITLE'))]))).toMatch(/=/)
    expect(meta(flacWith([4, cat(one, Uint8Array.of(1))]))).toMatch(/^unreadable/)
    // a file whose kind of tags this version does not read
    expect(meta(new Uint8Array(64))).toMatch(/^unreadable/)
    const m4a = cat(be32(16), enc('ftypM4A '), new Uint8Array(4), be32(24), enc('moov'))
    expect(meta(cat(m4a, be32(16), enc('udta'), new Uint8Array(8)))).toMatch(/M4A/)
  })

  it("readSoundTags assembles an Ogg's comment packet across pages, and a cut one is unreadable", () => {
    // review r5: Opus lets its comment packet span pages; the export writes it so too
    const description = 'd'.repeat(65_536)
    const long = withTags(opus(), { title: 'Test', description })
    expect(meta(long)).toEqual({ title: 'Test', description })
    // every page numbered in order, its checksum right, the audio packet's bytes kept
    let pages = 0
    for (let at = 0; at < long.length; pages++) {
      const count = long[at + 26]!
      const size = long.subarray(at + 27, at + 27 + count).reduce((a, b) => a + b, 0)
      const page = long.slice(at, at + 27 + count + size)
      const v = new DataView(page.buffer)
      expect(v.getUint32(18, true)).toBe(pages)
      const crc = v.getUint32(22, true)
      v.setUint32(22, 0, true)
      expect(oggCrc(page)).toBe(crc)
      at += page.length
    }
    expect(pages).toBe(4)
    // the stream cut inside the packet, or a page's checksum wrong
    expect(meta(long.subarray(0, 40_000))).toMatch(/^unreadable/)
    const broken = long.slice()
    broken[200] = broken[200]! ^ 1
    expect(meta(broken)).toMatch(/^unreadable: .*checksum/)
  })

  it("retagSound rewrites a float WAV's tags and keeps its sound, its cue points and the other tags", () => {
    const labels = [{ id: 'l1', at: 1, end: 2, text: 'Hit' }]
    const wav = withWavLabels(
      floatWav([0.5, 1.25, -1.5], info(['INAM', 'Old'], ['ISFT', 'Recorder 2'])),
      labels,
    )
    const out = retagged(wav, { title: 'New', album: 'Talks' })
    expect(readWav(out).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5))
    expect(readWav(out).bits).toBe(32)
    expect(readWavLabels(out)).toEqual(labels)
    expect(meta(out)).toEqual({ title: 'New', album: 'Talks' })
    expect(latin(out)).toMatch(/ISFT.{4}Recorder 2/s)
    expect(latin(out)).not.toContain('Old')
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8)
    // the fmt and data chunks are the very bytes they were
    expect(same(out.subarray(12, 12 + 24 + 20), wav.subarray(12, 12 + 24 + 20))).toBe(true)
    // no tags left: only the other program's
    const cleared = retagged(out, {})
    expect(meta(cleared)).toEqual({})
    expect(latin(cleared)).toMatch(/ISFT.{4}Recorder 2/s)
    expect(latin(cleared)).not.toContain('INAM')
    // the same tags again: the very bytes
    expect(retagged(out, { title: 'New', album: 'Talks' })).toBe(out)
  })

  it("retagSound keeps a WAV's untouched tags and another program's odd item, its pad byte included, byte for byte", () => {
    // review r5: an odd item's own pad byte is copied, not made again
    const odd = cat(enc('ISFT'), le32(3), enc('abc'), Uint8Array.of(0x55))
    const twice = cat(chunk('IART', enc('A\0')), chunk('IART', enc('B\0')))
    const wav = floatWav([0.5], chunk('LIST', cat(enc('INFO'), odd, twice)))
    const out = retagged(wav, { ...(meta(wav) as object), title: 'T' })
    expect(latin(out)).toContain(latin(cat(odd, twice)))
    expect(meta(out)).toEqual({
      title: 'T',
      authors: [
        { name: 'A', role: 'artist' },
        { name: 'B', role: 'artist' },
      ],
    })
  })

  it("retagSound replaces only the changed fields of a FLAC's comments and keeps its vendor, its other comments and blocks and its sound", () => {
    // review r5: the vendor stays the encoder's; padding absorbs the growth
    const app = cat(enc('test'), Uint8Array.of(1, 2, 3))
    const flac = flacWith(
      [2, app],
      [
        4,
        comments(
          'Lavf62.3.100',
          enc('ENCODER=x'),
          enc('TITLE=Old'),
          enc('artist=A'),
          enc('ARTIST=B'),
          enc('TRACKNUMBER=7'),
        ),
      ],
      [1, new Uint8Array(1000)],
    )
    const out = retagged(flac, { ...(meta(flac) as object), title: 'New title', date: '2001' })
    expect(meta(out)).toMatchObject({ title: 'New title', date: '2001' })
    expect(latin(out)).toContain('Lavf62.3.100')
    // the untouched comments keep their bytes and order, a changed one its place; the new
    // ones end the list
    expect(latin(out)).toMatch(
      /ENCODER=x.{4}TITLE=New title.{4}artist=A.{4}ARTIST=B.{4}TRACKNUMBER=7.{4}DATE=2001/s,
    )
    expect(latin(out)).toContain(latin(app))
    // the sound starts where it did: the padding gave the bytes
    expect(out.length).toBe(flac.length)
    expect(audioAt(out)).toBe(audioAt(flac))
    expect(same(out.subarray(audioAt(out)), flac.subarray(audioAt(flac)))).toBe(true)
    expect(readFlac(out).channels[0]).toEqual(readFlac(flac).channels[0])
    // nothing changed: the very bytes; an exported FLAC has padding for later Info
    expect(retagged(flac, meta(flac) as object)).toBe(flac)
    const exported = withTags(plainFlac, { title: 'A' })
    const titled = retagged(exported, { title: 'A much longer title', album: 'Talks' })
    expect(meta(titled)).toEqual({ title: 'A much longer title', album: 'Talks' })
    expect(audioAt(titled)).toBe(audioAt(exported))
  })

  it('retagSound refuses a FLAC comment block past 16 MiB rather than write a wrong length', () => {
    // review r5 P1: a valid 0xFFFFFD-byte block grows past the 24-bit length with a title
    const item = new Uint8Array(0xfffffd - 12).fill(0x61)
    item.set(enc('FOREIGN='))
    const flac = flacWith([4, comments('', item)])
    expect(readFlac(flac).channels[0]!.length).toBe(tone[0]!.length)
    expect(meta(flac)).toEqual({})
    expect(retag(flac, { title: 'X' })).toMatch(/16 MiB/)
  })

  it('retagSound keeps 200,000 comments of another program without one call per comment', () => {
    // review r5: a valid block of many short fields opens and saves
    const many = Array.from({ length: 200_000 }, (_, i) => enc(`X=${i % 10}`))
    const flac = flacWith([4, commentArray('v', [enc('TITLE=Old'), ...many])])
    expect(meta(flac)).toEqual({ title: 'Old' })
    const out = retagged(flac, { title: 'New' })
    expect(meta(out)).toEqual({ title: 'New' })
    expect(out.length).toBe(flac.length)
  })

  it('retagSound refuses every file type but WAV and FLAC, and a WAV or FLAC it cannot rewrite exactly', () => {
    // MP3 (with a tag or not), Ogg, M4A, anything else: Info needs the sound encoded again
    const mp3 = cat(id3v23([['TIT2', latin1Text('Old')]]), frames)
    for (const file of [mp3, frames, opus(), new Uint8Array(64)])
      expect(retag(file, { title: 'T' })).toMatch(/without encoding its sound again/)
    // an RF64 WAV, a damaged RIFF, a WAV whose RIFF size is wrong, a damaged LIST INFO
    const rf64 = writeWav(tone, 8000)
    rf64.set(enc('RF64'))
    expect(retag(rf64, { title: 'T' })).toMatch(/RF64/)
    const tagged = withTags(writeWav(tone, 8000), { title: 'T' })
    expect(retag(tagged.subarray(0, 60), { title: 'U' })).toMatch(/^the tags/)
    expect(retag(cat(tagged, new Uint8Array(2)), { title: 'U' })).toMatch(/RIFF size/)
    const damaged = floatWav([0.5], chunk('LIST', cat(enc('INFO'), enc('ISFT'))))
    expect(retag(damaged, { title: 'U' })).toMatch(/LIST INFO/)
    // a FLAC whose audio the decoder refuses: junk where the frames should be
    const flac = withTags(plainFlac, { title: 'T' })
    expect(retag(cat(flac.subarray(0, audioAt(flac)), enc('junk')), { title: 'U' })).toMatch(
      /audio does not decode/,
    )
  })

  it("retagSound never moves a WAV's samples and keeps the pad byte after an odd last item", () => {
    // review r6: the pad byte of an odd last item lies outside the LIST body
    const odd = cat(enc('ISFT'), le32(3), enc('abc'))
    const list = cat(enc('LIST'), le32(4 + odd.length), enc('INFO'), odd, Uint8Array.of(0x55))
    const after = floatWav([0.5, 1.25], list)
    const out = retagged(after, { title: 'T' })
    expect(latin(out)).toContain(latin(cat(odd, Uint8Array.of(0x55))))
    expect(meta(out)).toEqual({ title: 'T' })
    // review r6: a LIST before the data that grows leaves JUNK in its place, the samples
    // where they were
    const fmt = floatWav([0.5]).subarray(12, 36)
    const data = chunk('data', new Uint8Array(Float32Array.of(0.5, 1.25, -1.5).buffer))
    const before = riff(fmt, info(['INAM', 'Old'], ['ISFT', 'Rec']), data)
    const at = latin(before).indexOf('data')
    const grown = retagged(before, { title: 'A much longer title' })
    expect(latin(grown).indexOf('data')).toBe(at)
    expect(same(grown.subarray(at, at + data.length), data)).toBe(true)
    expect(latin(grown)).toContain('JUNK')
    expect(latin(grown)).not.toContain('Old')
    expect(meta(grown)).toEqual({ title: 'A much longer title' })
    expect(readWav(grown).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5))
    // one that shrinks keeps its place, JUNK filling the rest
    const shrunk = retagged(before, {})
    expect(latin(shrunk).indexOf('data')).toBe(at)
    expect(latin(shrunk)).toMatch(/ISFT.{4}Rec/s)
    expect(meta(shrunk)).toEqual({})
  })

  it('retagSound never moves FLAC audio: every PADDING block gives room, else it refuses', () => {
    // review r6: padding of 1 and 100 bytes; the first alone cannot take the growth
    const flac = flacWith(
      [4, comments('v', enc('ALBUM=A'))],
      [1, new Uint8Array(1)],
      [1, new Uint8Array(100)],
    )
    const out = retagged(flac, { album: 'A', title: 'X' })
    expect(audioAt(out)).toBe(audioAt(flac))
    expect(out.length).toBe(flac.length)
    expect(meta(out)).toEqual({ title: 'X', album: 'A' })
    // no padding, or too little: refused, the sound never moved
    expect(retag(flacWith([4, comments('v')]), { title: 'X' })).toMatch(/PADDING/)
    expect(retag(flacWith([4, comments('v')], [1, new Uint8Array(3)]), { title: 'Long' })).toMatch(
      /PADDING/,
    )
    // a shrink with no padding: a new PADDING block takes the bytes
    const titled = flacWith([4, comments('v', enc('TITLE=A long old title'))])
    const cleared = retagged(titled, {})
    expect(audioAt(cleared)).toBe(audioAt(titled))
    expect(meta(cleared)).toEqual({})
  })

  it('retagSound replaces every name tag when the authors change, so a role change keeps the author', () => {
    // review r6: COMPOSER=Ana made the artist Ana; the composer tag went and no author was left
    const flac = flacWith([4, comments('v', enc('COMPOSER=Ana'))], [1, new Uint8Array(64)])
    const out = retagged(flac, { authors: [{ name: 'Ana', role: 'artist' }] })
    expect(meta(out)).toEqual({ authors: [{ name: 'Ana', role: 'artist' }] })
    expect(latin(out)).not.toContain('COMPOSER')
  })

  it('retagSound writes everything asked or refuses: a field the format has no tag for is named', () => {
    // review r6: source has no tag anywhere; language none in a WAV, keywords none in a FLAC
    const wav = floatWav([0.5])
    expect(retag(wav, { title: 'T', source: 'https://example.com' })).toMatch(/source/)
    expect(retag(wav, { language: ['de'] })).toMatch(/language/)
    expect(retag(wav, { authors: [{ name: 'Cy', role: 'composer' }] })).toMatch(/authors/)
    const flac = withTags(plainFlac, { title: 'A' })
    expect(retag(flac, { title: 'A', keywords: ['x'] })).toMatch(/keywords/)
    expect(retag(flac, { title: 'A', license: 'MIT', licenseText: 'Ask' })).toMatch(/license/)
    // what both formats hold goes through
    expect(meta(retagged(wav, { title: 'T', keywords: ['a', 'b'] }))).toEqual({
      title: 'T',
      keywords: ['a', 'b'],
    })
  })

  it('readSoundTags reports more ambiguous tags as unreadable (review r6)', () => {
    // RF64 always; a RIFF whose size ends before its LIST INFO
    const rf64 = writeWav(tone, 8000)
    rf64.set(enc('RF64'))
    expect(meta(rf64)).toMatch(/RF64/)
    const tagged = withTags(writeWav(tone, 8000), { title: 'T' })
    const short = tagged.slice()
    new DataView(short.buffer).setUint32(4, latin(tagged).indexOf('LIST') - 8, true)
    expect(meta(short)).toMatch(/^unreadable: .*RIFF size/)
    // two chained Ogg streams; a Vorbis comment header without its framing bit
    const one = withTags(opus(), { title: 'One' })
    expect(meta(cat(one, withTags(opus(), { title: 'Two' })))).toMatch(/more than one stream/)
    const vorbisId = cat(enc('\x01vorbis'), new Uint8Array(23))
    const vorbis = (framing: number) =>
      cat(
        ...oggPages(vorbisId, 0, 0, 2, 7),
        ...oggPages(
          cat(enc('\x03vorbis'), comments('v', enc('TITLE=V')), Uint8Array.of(framing)),
          0,
          1,
          0,
          7,
        ),
      )
    expect(meta(vorbis(1))).toEqual({ title: 'V' })
    expect(meta(vorbis(0))).toMatch(/framing bit/)
    // a FLAC comment that is not UTF-8; an ID3 tag in front of a FLAC; an ID3v2.4 footer
    // flag without its footer
    expect(meta(flacWith([4, comments('v', cat(enc('TITLE='), Uint8Array.of(0xff)))]))).toMatch(
      /UTF-8/,
    )
    const empty = cat(enc('ID3'), Uint8Array.of(4, 0, 0), syncsafe(0))
    expect(meta(cat(empty, flacWith([4, comments('v', enc('ALBUM=Interview'))])))).toMatch(
      /^unreadable/,
    )
    const footer = cat(enc('ID3'), Uint8Array.of(4, 0, 0x10), syncsafe(0))
    expect(meta(cat(footer, frames))).toMatch(/footer/)
  })

  it('readSoundTags reads an ID3v2.3 comment whose empty description is UTF-16 with a BOM', () => {
    // review r6: FF FE 00 00 is an empty description, not content
    const text = utf16('Evening').subarray(1)
    const comm = cat(Uint8Array.of(1), enc('eng'), Uint8Array.of(0xff, 0xfe, 0, 0), text)
    expect(meta(cat(id3v23([['COMM', comm]]), frames))).toEqual({ description: 'Evening' })
  })

  it('neither reading nor tagging changes a Node Buffer the caller holds', () => {
    // review r6: Buffer.slice shares memory; the reader zeroed a page CRC in the caller's file
    const file = Buffer.from(withTags(opus(), { title: 'Test' }))
    const copy = Buffer.from(file)
    expect(meta(file)).toEqual({ title: 'Test' })
    expect(file.equals(copy)).toBe(true)
    const plain = Buffer.from(opus())
    const before = Buffer.from(plain)
    // a packet on two pages: the pages after it numbered on
    const big = { title: 't'.repeat(4000), description: 'd'.repeat(65_000) }
    const long = withTags(plain, big)
    expect(plain.equals(before)).toBe(true)
    expect(meta(long)).toEqual(big)
  })

  it('a WAV is read and written only in the allowed layout: any other chunk locks its Info', () => {
    // review r7: an id3 chunk kept a cleared title; LIST wavl and a second data moved samples
    const fmt = floatWav([0.5]).subarray(12, 36)
    const data = chunk('data', new Uint8Array(Float32Array.of(0.5, 1.25).buffer))
    const title = info(['INAM', 'Old'])
    const id3 = chunk('id3 ', cat(enc('ID3'), new Uint8Array(7)))
    expect(meta(riff(fmt, title, id3, data))).toMatch(/^unreadable: .*id3/)
    expect(meta(riff(fmt, chunk('bext', new Uint8Array(8)), data))).toMatch(/bext/)
    expect(meta(riff(fmt, title, chunk('LIST', cat(enc('wavl'), data))))).toMatch(/LIST wavl/)
    expect(meta(riff(fmt, data, title, data))).toMatch(/data chunk or two/)
    expect(meta(riff(fmt, title))).toMatch(/data chunk or two/)
    // a LIST too short to name its type
    expect(meta(riff(fmt, chunk('LIST', enc('IN')), data))).toMatch(/LIST chunk is too short/)
    // a RIFF size two bytes short with no LIST at all
    const short = riff(fmt, data)
    new DataView(short.buffer).setUint32(4, short.length - 10, true)
    expect(soundInfo(short).locked).toMatch(/RIFF size/)
    // our own layouts read and write: tags, labels (cue and LIST adtl), filler
    const labelled = withWavLabels(riff(fmt, chunk('JUNK', new Uint8Array(4)), data), [
      { id: 'l1', at: 0, end: 1, text: 'Hit' },
    ])
    expect(soundInfo(labelled)).toEqual({ meta: {} })
    expect(meta(retagged(labelled, { title: 'T' }))).toEqual({ title: 'T' })
  })

  it('a FLAC is read only when every comment is UTF-8, and edited only when its whole audio decodes', () => {
    // review r7: a comment of another program with byte FF, and a FLAC cut after its metadata
    const foreign = flacWith([4, comments('v', cat(enc('EXTRA='), Uint8Array.of(0xff)))])
    expect(meta(foreign)).toMatch(/UTF-8/)
    const cut = flacWith([4, comments('v')], [1, new Uint8Array(64)])
    expect(soundInfo(cut.subarray(0, audioAt(cut))).locked).toMatch(/audio does not decode/)
  })

  it('a FLAC or WAV is certain only when the decoder accepts the whole file and nothing trails it', () => {
    // review r8: TITLE=Old in the comments and Old in a trailing ID3v1 tag; a clear left the
    // ID3v1 title in the file
    const flac = flacWith([4, comments('v', enc('TITLE=Old'))], [1, new Uint8Array(64)])
    expect(soundInfo(flac)).toEqual({ meta: { title: 'Old' } })
    const v1 = cat(enc('TAG'), enc('Old'), new Uint8Array(122))
    const trailed = cat(flac, v1)
    expect(readFlac(trailed).channels[0]!.length).toBeGreaterThan(0)
    // review r9: the tags read stay the Info, only locked for editing
    expect(soundInfo(trailed)).toEqual({
      meta: { title: 'Old' },
      locked: expect.stringMatching(/bytes follow its last audio frame/),
    })
    expect(retag(trailed, {})).toMatch(/bytes follow its last audio frame/)
    // zero padding after the frames: the decoder skips it, the Info is locked all the same
    expect(soundInfo(cat(flac, new Uint8Array(16))).locked).toMatch(/last audio frame/)
    // review r8: cut two bytes into its first frame, just after FF F8
    const at = audioAt(flac)
    expect([flac[at], flac[at + 1]! & 0xfe]).toEqual([0xff, 0xf8])
    const sniffed = flac.subarray(0, at + 2)
    expect(() => readFlac(sniffed)).toThrow()
    expect(soundInfo(sniffed).locked).toMatch(/audio does not decode/)
    expect(retag(sniffed, { title: 'New' })).toMatch(/audio does not decode/)
    // a WAV the decoder refuses (an 8-bit float), its chunks whole: since review r12 a WAV is
    // accounted for by its chunks alone, so its tags are rewritten, its data chunk copied
    const fmt = new Uint8Array(16)
    const v = new DataView(fmt.buffer)
    v.setUint16(0, 3, true)
    v.setUint16(2, 1, true)
    v.setUint32(4, 8000, true)
    v.setUint16(12, 1, true)
    v.setUint16(14, 8, true)
    const odd = riff(chunk('fmt ', fmt), chunk('data', new Uint8Array(4)))
    expect(soundInfo(odd).locked).toBeUndefined()
    expect(meta(retagged(odd, { title: 'T' }))).toEqual({ title: 'T' })
  })

  it('writeSoundInfo leaves out and names what the format cannot hold, and reads back the whole Info it holds', () => {
    // review r8: keywords edited away and back, then Save As FLAC: the FLAC held no keyword
    // and nothing said so; now it is named, never silently lost and never a refusal
    const wav = withTags(writeWav(tone, 8000), { title: 'Radio', keywords: ['radio'] })
    const flac = encodeFlacFile(tone, 8000, 16)
    const kept = writeSoundInfo(flac, { title: 'Radio', keywords: ['radio'] }, ENCODED)
    expect(kept.dropped).toEqual(['keywords'])
    expect(meta(kept.bytes)).toEqual({ title: 'Radio' })
    // the table: a WAV holds keywords but no language, and no sound file a source
    expect(SOUND_INFO_FIELDS.wav).toContain('keywords')
    expect(SOUND_INFO_FIELDS.flac).not.toContain('keywords')
    expect(SOUND_INFO_FIELDS.flac).toContain('language')
    expect(SOUND_INFO_FIELDS.m4a).toEqual([])
    const fresh = writeWav(tone, 8000)
    const all = { title: 'T', keywords: ['k'], language: ['fr'], source: 'https://x.org' }
    const out = writeSoundInfo(fresh, all, ENCODED)
    expect(out.dropped).toEqual(['language', 'source'])
    expect(meta(out.bytes)).toEqual({ title: 'T', keywords: ['k'] })
    // a WAV's one name tag: the artists, the composer named as left out
    const named = writeSoundInfo(
      fresh,
      {
        authors: [
          { name: 'Ann', role: 'composer' },
          { name: 'Bo', role: 'artist' },
        ],
      },
      ENCODED,
    )
    expect(named.dropped).toEqual(['authors: Ann (composer)'])
    // a licence and a licence text: one rights tag keeps the licence
    expect(
      writeSoundInfo(fresh, { license: 'CC0-1.0', licenseText: 'Free' }, ENCODED).dropped,
    ).toEqual(['licenseText'])
    // a field that would not read back as asked: left out and named (review r10)
    expect(writeSoundInfo(fresh, { title: 'x'.repeat(70000) }, ENCODED).dropped).toEqual(['title'])
    // in place, into the file itself: every field must fit, nothing is left out
    expect(meta(writeSoundInfo(wav, { title: 'News', keywords: ['radio'] }, SOURCE).bytes)).toEqual(
      {
        title: 'News',
        keywords: ['radio'],
      },
    )
    expect(() => writeSoundInfo(wav, { title: 'Radio', source: 'https://x.org' }, SOURCE)).toThrow(
      /source/,
    )
    // a copy of it into another file leaves the source out and names it
    const copy = writeSoundInfo(wav, { title: 'Radio', source: 'https://x.org' }, COPY)
    expect(copy.dropped).toEqual(['source'])
    expect(meta(copy.bytes)).toEqual({ title: 'Radio' })
  })

  it('FLAC padding takes an exact fit in any block, and every FLAC export has room for Info', async () => {
    // review r7 P3: a full first block, an empty second one; one byte shorter
    const flac = flacWith(
      [4, comments('v', enc('TITLE=Long'))],
      [1, new Uint8Array(0xffffff)],
      [1, new Uint8Array(0)],
    )
    const out = retagged(flac, { title: 'Lon' })
    expect(audioAt(out)).toBe(audioAt(flac))
    expect(meta(out)).toEqual({ title: 'Lon' })
    // review r8 P3: two blocks one byte short of full, two bytes shorter: one byte each
    const nearly = flacWith(
      [4, comments('v', enc('TITLE=Long'))],
      [1, new Uint8Array(0xfffffe)],
      [1, new Uint8Array(0xfffffe)],
    )
    const lo = retagged(nearly, { title: 'Lo' })
    expect(audioAt(lo)).toBe(audioAt(nearly))
    expect(meta(lo)).toEqual({ title: 'Lo' })
    // review r7: an untagged export takes its first title in place
    const { encodeAudio } = await import('../src/encoders/encode')
    const exported = await encodeAudio(tone, 8000, 'flac')
    const titled = retagged(exported, { title: 'First' })
    expect(audioAt(titled)).toBe(audioAt(exported))
    expect(meta(titled)).toEqual({ title: 'First' })
  })

  it("only a WAV's and a FLAC's tags are read with certainty: any other file's are shown as read and locked", () => {
    // review r7: a truncated Opus kept a title that looked certain
    const opusFile = withTags(opus(), { title: 'Test' })
    expect(soundInfo(opusFile)).toEqual({
      meta: { title: 'Test' },
      locked: expect.stringMatching(/^its tags are shown as read, not checked/),
    })
    const mp3 = cat(id3v23([['TIT2', latin1Text('Old')]]), frames)
    expect(soundInfo(mp3).locked).toMatch(/shown as read/)
  })

  it('review r9: tags read but not certain stay the Info, locked for editing only', () => {
    // one zero byte after a tagged FLAC's frames: its tags were replaced by {} and lost
    const flac = flacWith([4, comments('v', enc('TITLE=Voice'), enc('LICENSE=CC-BY-4.0'))])
    const trailing = cat(flac, new Uint8Array(1))
    const read = soundInfo(trailing)
    expect(read.meta).toEqual({ title: 'Voice', license: 'CC-BY-4.0' })
    expect(read.locked).toMatch(/bytes follow its last audio frame/)
    // the editor's open does not decode the frames; the first edit or save in place does
    expect(soundInfo(trailing, { deep: false }).locked).toBeUndefined()
    expect(retag(trailing, { title: 'New' })).toMatch(/bytes follow its last audio frame/)
    // carried into a WAV written from it
    const wav = writeSoundInfo(writeWav(tone, 8000), read.meta, ENCODED)
    expect(meta(wav.bytes)).toEqual({ title: 'Voice', license: 'CC-BY-4.0' })
    expect(wav.dropped).toEqual([])
  })

  it('review r9: a FLAC of no whole frame is not certain; a WAV is certain by its chunks alone (review r12)', () => {
    const fmt = new Uint8Array(16)
    const v = new DataView(fmt.buffer)
    v.setUint16(0, 1, true)
    v.setUint16(2, 1, true)
    v.setUint32(4, 8000, true)
    v.setUint32(8, 16000, true)
    v.setUint16(12, 2, true)
    v.setUint16(14, 16, true)
    // the retag is chunk-level: the sample layout is never parsed, the data chunk copied
    const three = riff(chunk('fmt ', fmt), chunk('data', Uint8Array.of(1, 2, 3)))
    expect(soundInfo(three).locked).toBeUndefined()
    const titled = retagged(three, { title: 'T' })
    expect(meta(titled)).toEqual({ title: 'T' })
    expect(latin(titled)).toContain(latin(chunk('data', Uint8Array.of(1, 2, 3))))
    // a WAVE without its fmt or data chunk is not certain
    expect(soundInfo(riff(chunk('fmt ', fmt))).locked).toMatch(/no data chunk/)
    expect(soundInfo(riff(chunk('data', Uint8Array.of(1, 2)))).locked).toMatch(/no fmt chunk/)
    // STREAMINFO's sample count unknown and the file cut after its metadata
    const padded = flacWith([1, new Uint8Array(64)])
    const unknown = padded.slice(0, audioAt(padded))
    unknown[8 + 13] = unknown[8 + 13]! & 0xf0
    unknown.fill(0, 8 + 14, 8 + 18)
    expect(soundInfo(unknown).locked).toMatch(/no complete audio frame|does not decode/)
    expect(retag(unknown, { title: 'T' })).toMatch(/no complete audio frame|does not decode/)
  })

  it('review r9: one author mapping, ordered and structured, for the writer and the read-back', () => {
    const fresh = writeWav(tone, 8000)
    // a WAV with an artist and an author without a role: both are artists, both held
    const both = writeSoundInfo(
      fresh,
      { authors: [{ name: 'Alice', role: 'artist' }, { name: 'Bob' }] },
      ENCODED,
    )
    expect(both.dropped).toEqual([])
    expect(readSoundTags(both.bytes).meta!.authors?.map((a) => a.name)).toEqual(['Alice', 'Bob'])
    // reordered in place: the new order is written, or the save refused, never a false success
    const swapped = writeSoundInfo(
      both.bytes,
      { authors: [{ name: 'Bob' }, { name: 'Alice' }] },
      SOURCE,
    )
    expect(readSoundTags(swapped.bytes).meta!.authors?.map((a) => a.name)).toEqual(['Bob', 'Alice'])
    // a FLAC with an arranger: the credits it holds, the arranger named as left out
    const flac = writeSoundInfo(
      encodeFlacFile(tone, 8000, 16),
      {
        authors: [
          { name: 'Ann', role: 'composer' },
          { name: 'Dan', role: 'arranger' },
        ],
      },
      ENCODED,
    )
    expect(flac.dropped).toEqual(['authors: Dan (arranger)'])
    expect(readSoundTags(flac.bytes).meta!.authors).toEqual([{ name: 'Ann', role: 'composer' }])
    // a role or a name with a colon is compared as data, never joined into a string
    expect(heldAuthors([{ name: 'Sam', role: 'artist:credit' }], 'flac').held).toEqual([])
    expect(heldAuthors([{ name: 'credit:Sam' }], 'flac').held).toEqual([
      { name: 'credit:Sam', role: 'artist' },
    ])
  })

  it('review r9: a faithful encode and one save route, by the sniffed encoding and op kind', () => {
    // a float WAV keeps a sample past ±1; 16 and 24-bit WAVs and FLACs are told apart
    const float = writeFloatWav([Float32Array.of(1.25, -0.5)], 8000)
    expect(readWav(float).channels[0]![0]).toBe(1.25)
    expect(soundEncoding(float)).toBe('wav-float32')
    expect(soundEncoding(floatWav([1.25]))).toBe('wav-float32')
    expect(soundEncoding(writeWav(tone, 8000))).toBe('wav-pcm16')
    expect(soundEncoding(writeWav(tone, 8000, 24))).toBe('wav-pcm24')
    expect(soundEncoding(encodeFlacFile(tone, 8000, 24))).toBe('flac24')
    const route = (
      soundEdited: boolean,
      explicit: boolean,
      source: Uint8Array,
      destination: EncodingId,
    ) =>
      planSave({
        source,
        soundEdited,
        infoChanged: false,
        inPlace: false,
        explicit,
        destination,
      }).route
    expect(route(false, false, float, 'wav-float32')).toBe('keep')
    // a sound op ran (a no-op too), a bitrate or depth was given, or the encodings differ
    expect(route(true, false, float, 'wav-float32')).toBe('encode')
    expect(route(false, true, Uint8Array.of(0xff, 0xfb, 0x90, 0x64), 'mp3')).toBe('encode')
    expect(route(false, false, float, 'wav-pcm24')).toBe('encode')
    expect(route(false, false, writeWav(tone, 8000), 'flac16')).toBe('encode')
  })

  it('review r10: fields never throw into another file; a FLAC keeps its own author order', () => {
    // COMPOSER before ARTIST in the file: a title edit in place kept failing on the authors
    const flac = flacWith(
      [4, comments('v', enc('COMPOSER=C'), enc('ARTIST=A'))],
      [1, new Uint8Array(256)],
    )
    const opened = readSoundTags(flac).meta!
    const titled = writeSoundInfo(flac, { ...opened, title: 'T' }, SOURCE)
    expect(readSoundTags(titled.bytes).meta).toMatchObject({ title: 'T' })
    // a credit with the list separator, a keyword with it: left out and named, the rest written
    for (const fresh of [writeWav(tone, 8000), encodeFlacFile(tone, 8000, 16)]) {
      const out = writeSoundInfo(fresh, { title: 'T', authors: [{ name: 'A; B' }] }, ENCODED)
      expect(out.dropped).toEqual(['authors: A; B (artist)'])
      expect(meta(out.bytes)).toEqual({ title: 'T' })
    }
    const words = writeSoundInfo(writeWav(tone, 8000), { title: 'T', keywords: ['a, b'] }, ENCODED)
    expect(words.dropped).toEqual(['keywords'])
    expect(meta(words.bytes)).toEqual({ title: 'T' })
    // a title too long for a tag: named, never a refusal into another file; into the source, refused
    expect(
      writeSoundInfo(writeWav(tone, 8000), { title: 'x'.repeat(70000) }, ENCODED).dropped,
    ).toEqual(['title'])
    expect(() =>
      writeSoundInfo(writeWav(tone, 8000), { title: 'x'.repeat(70000) }, SOURCE),
    ).toThrow(InfoNotWritten)
  })

  it('review r10: one closed encoding table, sniffed from the bytes, with exact extensions', () => {
    // an ADTS AAC frame (layer bits 00) is no MP3
    expect(soundEncoding(Uint8Array.of(0xff, 0xf1, 0x50, 0x80, 0, 0x1f, 0xfc))).toBe('aac')
    expect(soundEncoding(Uint8Array.of(0xff, 0xfb, 0x90, 0x64))).toBe('mp3')
    expect(writerOf('aac')).toBeUndefined()
    expect(writerOf('wav-float32')).toEqual({ format: 'wav', float: 32 })
    expect(takesExtension('wav-pcm16', 'wa')).toBe(false)
    expect(takesExtension('opus', 'opus')).toBe(true)
    expect(takesExtension('aac', 'mp3')).toBe(false)
  })

  const plan = (source: Uint8Array, more: Partial<Parameters<typeof planSave>[0]> = {}) =>
    planSave({
      source,
      soundEdited: false,
      infoChanged: true,
      inPlace: true,
      explicit: false,
      destination: undefined,
      ...more,
    })

  it('review r11: an Info-only save rewrites only the tags of a WAV or FLAC of any coding; any other file refuses, never encodes', () => {
    // an 8-bit FLAC had no encoding and was encoded again as 16-bit FLAC, its blocks lost
    expect(soundEncoding(pcm8)).toBe('wav-pcm8')
    expect(soundEncoding(flac8)).toBe('flac-other')
    expect(plan(pcm8).route).toBe('keep')
    expect(plan(flac8).route).toBe('keep')
    expect(plan(flac8, { inPlace: false, destination: 'flac-other' }).route).toBe('keep')
    // an MP3's, an Ogg's or an M4A's Info change: refused, never encoded; unchanged, kept
    for (const other of [frames, opus(), mp4('mp4a'), mp2]) {
      expect(plan(other).route).toBe('refuse')
      expect(plan(other, { infoChanged: false }).route).toBe(
        soundEncoding(other) ? 'keep' : 'refuse',
      )
    }
    // the 8-bit WAV retagged: its samples as they were
    const out = writeSoundInfo(pcm8, { title: 'T' }, SOURCE)
    expect(meta(out.bytes)).toEqual({ title: 'T' })
    expect(readWav(out.bytes).channels).toEqual(readWav(pcm8).channels)
  })

  it('review r11: a sound-edit save only with the exact writer of the codec: no ALAC as AAC, no 64-bit float, no MP2 as MP3', () => {
    expect(soundEncoding(mp4('mp4a'))).toBe('m4a')
    expect(soundEncoding(mp4('alac'))).toBe('mp4-other')
    expect(soundEncoding(mp2)).toBe('mp2')
    expect(soundKind(mp2)).toBeUndefined()
    expect(soundEncoding(float64)).toBe('wav-float64')
    expect(writerOf('wav-float64')).toBeUndefined()
    const edited = (source: Uint8Array) => plan(source, { soundEdited: true, infoChanged: false })
    for (const source of [mp4('alac'), float64, mp2, pcm8, flac8])
      expect(edited(source).route).toBe('refuse')
    // an M4A after a sound edit is never encoded in place, whatever its codec (review r13);
    // a copy of it as M4A is written with the M4A writer
    expect(edited(mp4('mp4a')).route).toBe('refuse')
    expect(plan(mp4('mp4a'), { soundEdited: true, inPlace: false, destination: 'm4a' })).toEqual({
      route: 'encode',
      encoding: 'm4a',
      writer: { format: 'm4a' },
    })
    expect(edited(floatWav([0.5]))).toMatchObject({ writer: { format: 'wav', float: 32 } })
    // a copy of an MP2 named .mp3 is an MP3 encode, never its Layer II frames kept
    expect(plan(mp2, { infoChanged: false, inPlace: false, destination: 'mp3' }).route).toBe(
      'encode',
    )
  })

  it('review r11: fields are filtered once before writing, and the file read back is what it holds', () => {
    expect(fitFields({ title: 'T', keywords: ['a, b'] }, 'wav')).toEqual({
      kept: { title: 'T' },
      dropped: ['keywords'],
    })
    expect(unfit({ keywords: ['a, b'] }, 'wav')).toEqual(['keywords'])
    expect(unfit({ title: ' T' }, 'flac')).toEqual(['title'])
    expect(unfit({ title: 'T', keywords: ['a', 'b'] }, 'wav')).toEqual([])
    // the 8-bit WAV copied with a title and a keyword with the separator: the title written,
    // the keyword named, its samples copied, never a refusal
    const out = writeSoundInfo(pcm8, { title: 'T', keywords: ['a, b'] }, COPY)
    expect(out.dropped).toEqual(['keywords'])
    expect(out.held).toEqual({ title: 'T' })
    expect(readWav(out.bytes).channels).toEqual(readWav(pcm8).channels)
    // into the source itself: refused, nothing written
    expect(() => writeSoundInfo(pcm8, { title: 'T', keywords: ['a, b'] }, SOURCE)).toThrow(
      /keywords/,
    )
  })

  it('review r12: a real 8-bit FLAC retags in place, its frames byte for byte', () => {
    expect(readFlac(flac8).channels[0]!.length).toBe(16)
    expect(soundEncoding(flac8)).toBe('flac-other')
    expect(soundInfo(flac8).locked).toBeUndefined()
    expect(plan(flac8).route).toBe('keep')
    const out = writeSoundInfo(flac8, { title: 'Eight' }, SOURCE)
    expect(meta(out.bytes)).toEqual({ title: 'Eight' })
    expect(same(out.bytes.subarray(audioAt(out.bytes)), flac8.subarray(audioAt(flac8)))).toBe(true)
  })

  it('review r12: an Info-only WAV retag is chunk-level, for a µ-law WAV too', () => {
    const fmt = new Uint8Array(18)
    const v = new DataView(fmt.buffer)
    v.setUint16(0, 7, true)
    v.setUint16(2, 1, true)
    v.setUint32(4, 8000, true)
    v.setUint32(8, 8000, true)
    v.setUint16(12, 1, true)
    v.setUint16(14, 8, true)
    const data = Uint8Array.from({ length: 128 }, (_, i) => (i * 37) & 0xff)
    const mulaw = riff(chunk('fmt ', fmt), chunk('fact', le32(128)), chunk('data', data))
    expect(soundEncoding(mulaw)).toBe('wav-other')
    expect(soundInfo(mulaw).locked).toBeUndefined()
    const out = writeSoundInfo(mulaw, { title: 'Law' }, SOURCE)
    expect(meta(out.bytes)).toEqual({ title: 'Law' })
    expect(latin(out.bytes)).toContain(latin(chunk('data', data)))
  })

  it('review r12: an MP4 is AAC only by its esds object type: MP3 in MP4 has no writer', () => {
    expect(soundEncoding(mp4('mp4a', 0x40))).toBe('m4a')
    expect(soundEncoding(mp4('mp4a', 0x6b))).toBe('mp4-other')
    expect(plan(mp4('mp4a', 0x6b), { soundEdited: true, infoChanged: false }).route).toBe('refuse')
  })

  it('review r13: a write into the source keeps its encoding: no MP4 encoded in place, no --bits into it', () => {
    // an MP4's codec from its bytes only informs messages: no in-place writer for any of them
    for (const source of [mp4('mp4a', 0x40), mp4('mp4a', 0x6b), mp4('alac')]) {
      const edited = plan(source, { soundEdited: true, infoChanged: false })
      expect(edited.route).toBe('refuse')
      expect(inPlaceWriterOf(soundEncoding(source))).toBeUndefined()
    }
    expect(inPlaceWriterOf('wav-pcm24')).toEqual({ format: 'wav', bits: 24 })
    // an encoding asked for (--bits) into the file itself: refused, even of its own family
    const wav16 = writeWav([Float32Array.of(0.5, -0.5)], 8000)
    for (const destination of ['wav-pcm24', 'wav-pcm16'] as const)
      expect(plan(wav16, { soundEdited: true, explicit: true, destination }).route).toBe('refuse')
    // the same sound edit into another file encodes
    expect(
      plan(wav16, { soundEdited: true, explicit: true, inPlace: false, destination: 'wav-pcm24' })
        .route,
    ).toBe('encode')
    // a plain sound edit in place: the source's own encoding, as before
    expect(plan(wav16, { soundEdited: true })).toMatchObject({
      route: 'encode',
      encoding: 'wav-pcm16',
    })
  })

  it('review r13: what a file does not hold is named field by field and author by author', () => {
    const asked: ProjectMeta = {
      license: 'MIT',
      licenseText: 'Permission is hereby granted',
      authors: [
        { name: 'Al', role: 'artist' },
        { name: 'Bo', role: 'composer' },
      ],
    }
    const wav = writeWav([Float32Array.of(0.5, -0.5)], 8000)
    const out = writeSoundInfo(wav, asked, { keep: true, toSource: false })
    expect(out.held).toEqual({ license: 'MIT', authors: [{ name: 'Al', role: 'artist' }] })
    // the file handed back again names exactly what the first save left out
    expect(unheld(asked, soundInfo(out.bytes).meta)).toEqual(out.dropped)
    expect(unheld(asked, out.held)).toEqual(['licenseText', 'authors: Bo (composer)'])
    expect(unheld(asked, asked)).toEqual([])
  })

  it('review r14: a credit asked twice is held once, so the second is named again; a WAV has exactly one fmt chunk', () => {
    const twice: ProjectMeta = {
      authors: [
        { name: 'Al', role: 'artist' },
        { name: 'Al', role: 'artist' },
      ],
    }
    const wav = writeWav([Float32Array.of(0.5, -0.5)], 8000)
    const out = writeSoundInfo(wav, twice, { keep: true, toSource: false })
    expect(out.dropped).toEqual(['authors: Al (artist)'])
    expect(unheld(twice, soundInfo(out.bytes).meta)).toEqual(out.dropped)
    // a second fmt chunk: not accounted for, its Info locked
    const fmt = new Uint8Array(16)
    const v = new DataView(fmt.buffer)
    v.setUint16(0, 1, true)
    v.setUint16(2, 1, true)
    v.setUint32(4, 8000, true)
    v.setUint32(8, 16000, true)
    v.setUint16(12, 2, true)
    v.setUint16(14, 16, true)
    const two = riff(chunk('fmt ', fmt), chunk('fmt ', fmt), chunk('data', new Uint8Array(4)))
    expect(soundInfo(two).locked).toMatch(/fmt/)
    expect(soundInfo(riff(chunk('fmt ', fmt), chunk('data', new Uint8Array(4)))).locked).toBe(
      undefined,
    )
  })

  it("review r16: a sound edit is encoded in place only when the file's tags were read: unreadable ones are never dropped", () => {
    const edited = (source: Uint8Array) => plan(source, { soundEdited: true, infoChanged: false })
    expect(edited(frames)).toMatchObject({ route: 'encode', encoding: 'mp3' })
    // an ID3 tag with an extended header: not read, so the encode would lose it
    const unread = cat(id3v23([['TIT2', utf16('x')]], 0x40), frames)
    expect(soundEncoding(unread)).toBe('mp3')
    const refused = edited(unread)
    expect(refused.route).toBe('refuse')
    expect(refused.route === 'refuse' && refused.why).toMatch(/tags/)
    // into another file the encode is the user's copy, its Info what the document holds
    expect(plan(unread, { soundEdited: true, inPlace: false, destination: 'mp3' }).route).toBe(
      'encode',
    )
  })
})
