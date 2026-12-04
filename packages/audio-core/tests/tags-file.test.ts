// SPDX-License-Identifier: Apache-2.0
// A sound file's own tags (docs/format/gladaudio.md, The project's tags): read back into
// `meta` when the file opens, and rewritten in place by an Info-only save without touching
// the sound or the tags of other programs.
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { readFlac } from '../src/flac-decode'
import { muxOpus } from '../src/encoders/ogg-mux'
import { withTags } from '../src/tags'
import { readSoundTags, retagSound } from '../src/tags-file'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'
import { sine } from './helpers'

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

const syncsafe = (n: number) =>
  Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff)
/** an ID3v2.3 tag (plain frame sizes) with UTF-16 text, padding after the frames */
function id3v23(frames: [string, Uint8Array][], flags = 0): Uint8Array {
  const body = cat(
    ...frames.map(([id, data]) => cat(enc(id), be32(data.length), Uint8Array.of(0, 0), data)),
    new Uint8Array(20),
  )
  return cat(enc('ID3'), Uint8Array.of(3, 0, flags), syncsafe(body.length), body)
}
const utf16 = (s: string) => {
  const out = new Uint8Array(3 + s.length * 2)
  out.set([1, 0xff, 0xfe])
  for (let i = 0; i < s.length; i++)
    new DataView(out.buffer).setUint16(3 + i * 2, s.charCodeAt(i), true)
  return out
}
const frames = Uint8Array.of(0xff, 0xfb, 0x90, 0x64, ...Array.from({ length: 60 }, (_, i) => i))

describe("a sound file's own tags", () => {
  it('readSoundTags reads back what each format was tagged with, roles from the tags', () => {
    // WAV has no composer or lyricist tag: the artist tag falls back to the artists
    expect(readSoundTags(withTags(writeWav(tone, 8000), FULL))).toEqual({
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
    expect(readSoundTags(withTags(encodeFlacFile(tone, 8000, 16), FULL))).toEqual(rest)
    const ogg = muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1)
    expect(readSoundTags(withTags(ogg, FULL))).toEqual(rest)
    const { language: __, ...mp3 } = rest
    expect(readSoundTags(withTags(frames, FULL))).toEqual(mp3)
    // a name two tags give is one author, the composer before the artist
    const both = { authors: [{ name: 'Cy', role: 'composer' }, { name: 'Bo' }] }
    expect(readSoundTags(withTags(frames, both)).authors).toEqual([
      { name: 'Cy', role: 'composer' },
      { name: 'Bo', role: 'artist' },
    ])
    // other terms than an SPDX expression are the license text
    expect(readSoundTags(withTags(writeWav(tone, 8000), { licenseText: 'Ask first' }))).toEqual({
      licenseText: 'Ask first',
    })
    // no tags, or a file of another kind
    expect(readSoundTags(writeWav(tone, 8000))).toEqual({})
    expect(readSoundTags(new Uint8Array(8))).toEqual({})
  })

  it('readSoundTags reads ID3v2.3 UTF-16 frames and leaves out what a field cannot hold', () => {
    const mp3 = cat(
      id3v23([
        ['TIT2', utf16('Night')],
        ['TPE1', utf16('Ana; Bo')],
        ['TYER', Uint8Array.of(0, ...enc('1987'))],
        ['TALB', Uint8Array.of(0, ...enc('Side\u0001B'))],
      ]),
      frames,
    )
    expect(readSoundTags(mp3)).toEqual({
      title: 'Night',
      authors: [
        { name: 'Ana', role: 'artist' },
        { name: 'Bo', role: 'artist' },
      ],
      album: 'SideB',
      date: '1987',
    })
  })

  it("retagSound rewrites a float WAV's tags and keeps its sound, its cue points and the other tags", () => {
    const labels = [{ id: 'l1', at: 1, end: 2, text: 'Hit' }]
    const wav = withWavLabels(
      floatWav([0.5, 1.25, -1.5], info(['INAM', 'Old'], ['ISFT', 'Recorder 2'])),
      labels,
    )
    const out = retagSound(wav, { title: 'New', album: 'Talks' })!
    expect(readWav(out).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5))
    expect(readWav(out).bits).toBe(32)
    expect(readWavLabels(out)).toEqual(labels)
    expect(readSoundTags(out)).toEqual({ title: 'New', album: 'Talks' })
    expect(latin(out)).toMatch(/ISFT.{4}Recorder 2/s)
    expect(latin(out)).not.toContain('Old')
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8)
    // the fmt and data chunks are the very bytes they were
    expect(Buffer.compare(out.subarray(12, 12 + 24 + 20), wav.subarray(12, 12 + 24 + 20))).toBe(0)
    // no tags left: only the other program's
    const cleared = retagSound(out, {})!
    expect(readSoundTags(cleared)).toEqual({})
    expect(latin(cleared)).toMatch(/ISFT.{4}Recorder 2/s)
    expect(latin(cleared)).not.toContain('INAM')
  })

  it("retagSound rewrites a FLAC's and an MP3's tags and keeps the sound and the other tags", () => {
    const flac = withTags(encodeFlacFile(tone, 8000, 16), { title: 'Old' })
    const out = retagSound(flac, { title: 'New', date: '2001' })!
    expect(readSoundTags(out)).toEqual({ title: 'New', date: '2001' })
    expect(readFlac(out).channels[0]).toEqual(readFlac(flac).channels[0])
    expect(retagSound(out, {})!.length).toBeLessThan(out.length)

    const mp3 = cat(
      id3v23([
        ['TIT2', utf16('Old')],
        ['TRCK', Uint8Array.of(0, ...enc('7'))],
        ['TYER', Uint8Array.of(0, ...enc('1987'))],
      ]),
      frames,
    )
    const tagged = retagSound(mp3, { title: 'New' })!
    expect(tagged[3]).toBe(4)
    expect(readSoundTags(tagged)).toEqual({ title: 'New' })
    expect(latin(tagged)).toContain('TRCK')
    expect(latin(tagged)).not.toContain('TYER')
    expect(Buffer.compare(tagged.subarray(tagged.length - frames.length), frames)).toBe(0)
    // an MP3 without a tag gets one
    expect(readSoundTags(retagSound(frames, { title: 'T' })!)).toEqual({ title: 'T' })
  })

  it('retagSound refuses a file whose tags it cannot rewrite without touching the sound', () => {
    // an ID3 tag with unsynchronisation
    expect(retagSound(cat(id3v23([['TIT2', utf16('x')]], 0x80), frames), { title: 'T' })).toBe(
      undefined,
    )
    // an RF64 WAV, an Ogg, a damaged RIFF
    const rf64 = writeWav(tone, 8000)
    rf64.set(enc('RF64'))
    expect(retagSound(rf64, { title: 'T' })).toBe(undefined)
    expect(retagSound(muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1), {})).toBe(
      undefined,
    )
    const cut = withTags(writeWav(tone, 8000), { title: 'T' }).subarray(0, 60)
    expect(retagSound(cut, { title: 'T' })).toBe(undefined)
  })
})
