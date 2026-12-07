// SPDX-License-Identifier: Apache-2.0
// The song's metadata in a rendered sound's tags and in music read (docs/spec/music/
// interchange.md, Song metadata; format-ops.md, Song metadata).
import { describe, expect, it } from 'vitest'
import { newScore } from '@gladoffice/music-core'
import { musicSummary, renderMusic } from '../src/formats/music'

const song = () => {
  const doc = newScore('Harbour Song')
  doc.meta = {
    ...doc.meta,
    description: 'For the choir',
    authors: [
      { name: 'Ann Lee', role: 'composer' },
      { name: 'Bo', role: 'artist' },
    ],
    license: 'CC0-1.0',
  }
  return doc
}
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

describe('music metadata', () => {
  it('music render tags the audio with the song metadata', async () => {
    const wav = text((await renderMusic(song(), 'wav', { end: 1 })).bytes)
    expect(wav).toContain('INAM')
    expect(wav).toContain('Harbour Song')
    // the artist tag: the artists, else every author
    expect(wav).toMatch(/IART.{4}Bo\0/s)
    expect(wav).toContain('For the choir')
    const flac = text((await renderMusic(song(), 'flac', { end: 1 })).bytes)
    expect(flac).toContain('TITLE=Harbour Song')
    expect(flac).toContain('ARTIST=Bo')
    const plain = newScore('Plain')
    plain.meta.authors = [{ name: 'Cy', role: 'composer' }]
    expect(text((await renderMusic(plain, 'flac', { end: 1 })).bytes)).toContain('ARTIST=Cy')
  })

  it('music render leaves out and names the song fields the format cannot hold, never refusing', async () => {
    // review r8 (product rule): one writer for every sound file with Info
    const doc = song()
    doc.meta = { ...doc.meta, keywords: ['choir'] }
    const flac = await renderMusic(doc, 'flac', { end: 1 })
    expect(flac.dropped).toEqual(['keywords'])
    expect(text(flac.bytes)).toContain('TITLE=Harbour Song')
    // a WAV holds the keywords, and its one name tag the artist: the composer is named
    const wav = await renderMusic(doc, 'wav', { end: 1 })
    expect(text(wav.bytes)).toMatch(/IKEY.{4}choir/s)
    expect(wav.dropped).toEqual(['authors: Ann Lee (composer)'])
  })

  it('music read gives the common metadata', () => {
    const { transcription: _t, ...meta } = song().meta
    expect(
      musicSummary({ ...song(), meta: { ...song().meta, transcription: { deviations: [] } } }),
    ).toMatchObject(meta)
    expect(musicSummary(song())).not.toHaveProperty('transcription')
  })
})
