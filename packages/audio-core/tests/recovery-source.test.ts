// SPDX-License-Identifier: Apache-2.0
// What a WAV recovery copy keeps of its sound file (docs/spec/audio.md, Recovery).
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { muxOpus } from '../src/encoders/ogg-mux'
import { recoverySource, withRecoverySource } from '../src/recovery-source'
import { mp3Kbps } from '../src/sniff'
import { soundEncoding, writeSoundInfo } from '../src/sound-write'
import { withTags } from '../src/tags'
import { flacCarried, readSoundTags, tagLoss } from '../src/tags-file'
import { readWav, writeWav } from '../src/wav'
import { sine } from './helpers'

const enc = (s: string) => new TextEncoder().encode(s)
const tone = [sine(440, 0.05, 8000, 0.3)]
const wav = writeWav(tone, 8000)
const meta = { title: 'Song', authors: [{ name: 'Cy', role: 'composer' as const }] }

const mpeg = new Uint8Array(20_000)
mpeg.set([0xff, 0xfb, 0x90, 0x64])
/** an ID3v2.4 frame, and a Vorbis comment, that the reader does not map */
const track = Uint8Array.of(...enc('TRCK'), 0, 0, 0, 2, 0, 0, 0, 0x33)
const genre = Uint8Array.of(10, 0, 0, 0, ...enc('GENRE=Folk'))
const cover = { type: 6, body: Uint8Array.from({ length: 70_000 }, (_, i) => i) }

const files = {
  mp3: withTags(mpeg, meta, { items: [track] }),
  flac: withTags(encodeFlacFile(tone, 8000, 16), meta, { items: [genre], blocks: [cover] }),
  // a comment packet over several pages
  opus: withTags(
    muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1),
    { ...meta, description: 'x'.repeat(100_000) },
    { items: [genre] },
  ),
}

describe('a recovery copy of a sound file', () => {
  it.each(Object.entries(files))(
    'keeps every tag of an %s, and is still a WAV of the sound',
    (_kind, source) => {
      const edited = { ...meta, title: 'Edited' }
      const copy = withRecoverySource(wav, source, edited)
      expect(readWav(copy).channels).toEqual(readWav(wav).channels)
      const kept = recoverySource(copy)!
      expect(kept.wav).toEqual(wav)
      expect(kept.meta).toEqual(edited)
      expect(soundEncoding(kept.head)).toBe(soundEncoding(source))
      expect(readSoundTags(kept.head)).toEqual(readSoundTags(source))
      expect(tagLoss(kept.head)).toBeUndefined()
      expect(flacCarried(kept.head)).toEqual(flacCarried(source))
      expect(mp3Kbps(kept.head)).toBe(mp3Kbps(source))
      // a copy of a restored tab keeps the same again
      expect(withRecoverySource(kept.wav, kept.head, edited)).toEqual(copy)
    },
  )

  it('keeps a file without tags too, and finds nothing in an ordinary WAV', () => {
    expect(recoverySource(withRecoverySource(wav, mpeg, {}))).toMatchObject({ meta: {} })
    expect(recoverySource(wav)).toBeUndefined()
    expect(recoverySource(files.flac)).toBeUndefined()
  })

  it('gives a FLAC encoded after a restore the cover and comments of its source', () => {
    const { head } = recoverySource(withRecoverySource(wav, files.flac, meta))!
    const plain = encodeFlacFile(tone, 8000, 16)
    expect(writeSoundInfo(plain, meta, { toSource: false, source: head })).toEqual(
      writeSoundInfo(plain, meta, { toSource: true, source: files.flac }),
    )
  })
})
