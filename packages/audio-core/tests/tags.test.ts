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
  artist: 'Ana Löw',
  album: 'Talks',
  date: '2026',
  comment: 'take 2',
}
const text = (b: Uint8Array) => new TextDecoder().decode(b)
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

  it('no meta writes the file as it was', () => {
    const wav = writeWav(tone, 48000)
    expect(withTags(wav, undefined)).toBe(wav)
    expect(withTags(wav, {})).toBe(wav)
  })
})
