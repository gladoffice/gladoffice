// SPDX-License-Identifier: Apache-2.0
// A project's meta in a rendered file's tags (docs/format/gladaudio.md, The project).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { readFlac } from '../src/flac-decode'
import { muxOpus } from '../src/encoders/ogg-mux'
import { oggCrc } from '../src/encoders/ogg-mux'
import { withTags } from '../src/tags'
import { readWav, writeWav } from '../src/wav'
import { sine } from './helpers'

const META = {
  title: 'Interview',
  authors: [{ name: 'Ana Löw', role: 'artist' }],
  album: 'Talks',
  date: '2026',
  description: 'take 2',
}
const FULL = {
  title: 'Song',
  description: 'A song',
  keywords: ['folk', 'live'],
  authors: [
    { name: 'Cy', role: 'composer' },
    { name: 'Di', role: 'lyricist' },
    { name: 'Ana', role: 'artist' },
    { name: 'Eve', role: 'artist' },
  ],
  license: 'CC0-1.0',
  source: 'https://example.com',
  language: ['de', 'en'],
  album: 'Live',
  date: '1999',
}
const text = (b: Uint8Array) => new TextDecoder().decode(b)
const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true)

/** a WAV's LIST INFO subchunks, by id */
function infoChunks(wav: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  for (let at = 12; at + 8 <= wav.length;) {
    const size = u32(wav, at + 4)
    if (ascii(wav, at) === 'LIST' && ascii(wav, at + 8) === 'INFO')
      for (let i = at + 12; i < at + 8 + size;) {
        const n = u32(wav, i + 4)
        out[ascii(wav, i)] = text(wav.subarray(i + 8, i + 8 + n)).replace(/\0$/, '')
        i += 8 + n + (n % 2)
      }
    at += 8 + size + (size % 2)
  }
  return out
}

/** the `KEY=value` items of the Vorbis comments GladOffice wrote (FLAC or Opus) */
function vorbisItems(bytes: Uint8Array): string[] {
  // the item count follows the vendor string
  const at = Buffer.from(bytes).indexOf('GladOffice') + 10
  const items: string[] = []
  let i = at + 4
  for (let k = 0; k < u32(bytes, at); k++) {
    const n = u32(bytes, i)
    items.push(text(bytes.subarray(i + 4, i + 4 + n)))
    i += 4 + n
  }
  return items
}

/** an ID3v2.4 tag's text frames, by id (COMM's text after its language and description) */
function id3Frames(mp3: Uint8Array): Record<string, string> {
  const syncsafe = (at: number) =>
    (mp3[at]! << 21) | (mp3[at + 1]! << 14) | (mp3[at + 2]! << 7) | mp3[at + 3]!
  const end = 10 + syncsafe(6)
  const out: Record<string, string> = {}
  for (let at = 10; at < end;) {
    const size = syncsafe(at + 4)
    const body = mp3.subarray(at + 10, at + 10 + size)
    expect(body[0]).toBe(3)
    out[ascii(mp3, at)] =
      ascii(mp3, at) === 'COMM'
        ? text(body.subarray(body.indexOf(0, 4) + 1))
        : text(body.subarray(1))
    at += 10 + size
  }
  return out
}
const tone = [sine(440, 0.1, 48000, 0.3)]

describe('tags written from the project meta', () => {
  it('tags are written into WAV, FLAC, Ogg Opus and MP3, and the sound still reads', async () => {
    const wav = withTags(writeWav(tone, 48000), META)
    expect(text(wav)).toContain('LIST')
    expect(text(wav)).toContain('INFOINAM')
    expect(text(wav)).toContain('Ana Löw')
    expect(new DataView(wav.buffer).getUint32(4, true)).toBe(wav.length - 8)
    expect(readWav(wav).channels[0]).toEqual(readWav(writeWav(tone, 48000)).channels[0])

    const flac = withTags(encodeFlacFile(tone, 48000, 16), META)
    expect(text(flac)).toContain('TITLE=Interview')
    expect(text(flac)).toContain('ARTIST=Ana Löw')
    expect(readFlac(flac).channels[0]!.length).toBe(tone[0]!.length)

    const ogg = withTags(muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1), META)
    expect(text(ogg)).toContain('OpusTags')
    expect(text(ogg)).toContain('ALBUM=Talks')
    // every page's checksum still holds
    for (let at = 0; at < ogg.length;) {
      const count = ogg[at + 26]!
      let size = 0
      for (let i = 0; i < count; i++) size += ogg[at + 27 + i]!
      const page = ogg.slice(at, at + 27 + count + size)
      const crc = new DataView(page.buffer).getUint32(22, true)
      new DataView(page.buffer).setUint32(22, 0, true)
      expect(oggCrc(page)).toBe(crc)
      at += page.length
    }

    const { encodeMp3 } = await import('../src/encoders/mp3')
    const wasm = readFileSync(new URL('../src/encoders/rusty_mp3.wasm', import.meta.url))
    const mp3 = await encodeMp3({ left: tone[0]!, right: tone[0]!, sampleRate: 48000 }, wasm)
    const tagged = withTags(mp3, META)
    expect(text(tagged.subarray(0, 3))).toBe('ID3')
    expect(tagged[3]).toBe(4)
    expect(text(tagged)).toContain('TIT2')
    expect(text(tagged)).toContain('Interview')
    // the MP3 frames follow the tag unchanged
    expect(Buffer.compare(tagged.subarray(tagged.length - mp3.length), mp3)).toBe(0)
  })

  it('each format gets the common metadata in its own tags, names by role and lists joined with "; "', () => {
    const wav = infoChunks(withTags(writeWav(tone, 48000), FULL))
    expect(wav).toEqual({
      INAM: 'Song',
      IART: 'Ana; Eve',
      ICMT: 'A song',
      IKEY: 'folk; live',
      ICOP: 'CC0-1.0',
      IPRD: 'Live',
      ICRD: '1999',
    })
    const comments = [
      'TITLE=Song',
      'ARTIST=Ana; Eve',
      'COMPOSER=Cy',
      'LYRICIST=Di',
      'DESCRIPTION=A song',
      'LICENSE=CC0-1.0',
      'LANGUAGE=de',
      'LANGUAGE=en',
      'ALBUM=Live',
      'DATE=1999',
    ]
    expect(vorbisItems(withTags(encodeFlacFile(tone, 48000, 16), FULL))).toEqual(comments)
    const ogg = withTags(muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1), FULL)
    expect(vorbisItems(ogg)).toEqual(comments)
    // an MP3's frames follow an ID3 tag; a few bytes of a frame header are enough here
    const mp3 = Uint8Array.of(0xff, 0xfb, 0x90, 0x64, ...new Uint8Array(60))
    expect(id3Frames(withTags(mp3, FULL))).toEqual({
      TIT2: 'Song',
      TPE1: 'Ana; Eve',
      TCOM: 'Cy',
      TEXT: 'Di',
      COMM: 'A song',
      TCOP: 'CC0-1.0',
      TALB: 'Live',
      TDRC: '1999',
    })
    // licenseText when there is no SPDX expression
    const terms = { title: 'T', licenseText: 'Ask first' }
    expect(id3Frames(withTags(mp3, terms)).TCOP).toBe('Ask first')
    expect(infoChunks(withTags(writeWav(tone, 48000), terms)).ICOP).toBe('Ask first')
  })

  it('the artist tag falls back to every author', () => {
    const meta = { authors: [{ name: 'Cy', role: 'composer' }, { name: 'Bo' }] }
    expect(infoChunks(withTags(writeWav(tone, 48000), meta)).IART).toBe('Cy; Bo')
    expect(vorbisItems(withTags(encodeFlacFile(tone, 48000, 16), meta))).toEqual([
      'ARTIST=Cy; Bo',
      'COMPOSER=Cy',
    ])
  })

  it('no meta writes the file as it was', () => {
    const wav = writeWav(tone, 48000)
    expect(withTags(wav, undefined)).toBe(wav)
    expect(withTags(wav, {})).toBe(wav)
  })
})
