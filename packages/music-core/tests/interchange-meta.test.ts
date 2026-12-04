// SPDX-License-Identifier: Apache-2.0
// The song's metadata in MusicXML, ABC and MIDI (docs/spec/music/interchange.md, Song
// metadata; docs/format/README.md, Common metadata › In other formats).
import { describe, expect, it } from 'vitest'
import {
  exportAbc,
  exportMidi,
  exportMusicXml,
  importAbc,
  importMusicXml,
  newScore,
  type MusicDoc,
} from '../src'

const song = (meta: Partial<MusicDoc['meta']>): MusicDoc => {
  const doc = newScore('Harbour Song')
  doc.meta = { ...doc.meta, ...meta }
  return doc
}
const AUTHORS = [
  { name: 'Ann Lee', role: 'composer' },
  { name: 'Bo & Co', role: 'lyricist' },
  { name: 'Cy' },
]

describe('song metadata in other formats', () => {
  it('musicxml writes the song metadata and reads it back', async () => {
    const doc = song({
      authors: AUTHORS,
      license: 'CC-BY-4.0',
      source: 'https://example.org/harbour',
      keywords: ['folk'],
      transcription: { deviations: [] },
    })
    const { text } = exportMusicXml(doc)
    expect(text).toContain(
      '<identification><creator type="composer">Ann Lee</creator><creator type="lyricist">Bo &amp; Co</creator><creator type="author">Cy</creator><rights>CC-BY-4.0</rights><source>https://example.org/harbour</source></identification>',
    )
    const back = (await importMusicXml(text, { defaultMix: false })).doc
    // keywords and the transcription have no place in MusicXML
    expect(back.meta).toEqual({
      title: 'Harbour Song',
      authors: AUTHORS,
      license: 'CC-BY-4.0',
      source: 'https://example.org/harbour',
    })
    // licence text, when no SPDX expression says the terms
    const terms = exportMusicXml(song({ licenseText: 'All rights reserved by the choir' })).text
    expect(terms).toContain('<rights>All rights reserved by the choir</rights>')
    expect((await importMusicXml(terms)).doc.meta.licenseText).toBe(
      'All rights reserved by the choir',
    )
    // a song with a title only has no identification
    expect(exportMusicXml(song({})).text).not.toContain('<identification>')
  })

  it('musicxml reads a creator without type as author and poet as lyricist', async () => {
    const { text } = exportMusicXml(song({}))
    const xml = text.replace(
      '</work>',
      '</work><identification><creator>Ann</creator><creator type="poet">Bo</creator><creator type="transcriber">Cy</creator><creator type="not a name">Di</creator></identification>',
    )
    expect((await importMusicXml(xml)).doc.meta.authors).toEqual([
      { name: 'Ann' },
      { name: 'Bo', role: 'lyricist' },
      { name: 'Cy', role: 'transcriber' },
      { name: 'Di' },
    ])
  })

  it('abc writes a C: line a composer and reads them back', () => {
    const doc = song({ authors: [...AUTHORS, { name: 'Di', role: 'composer' }] })
    const { text } = exportAbc(doc)
    expect(text).toContain('C:Ann Lee\nC:Di\n')
    expect(text).not.toContain('C:Cy')
    expect(importAbc(text).doc.meta.authors).toEqual([
      { name: 'Ann Lee', role: 'composer' },
      { name: 'Di', role: 'composer' },
    ])
  })

  it('midi reports the metadata other than the title as lost', () => {
    expect(exportMidi(song({})).report.map((r) => r.what)).not.toContain(
      'song metadata other than the title is not represented in this MIDI export',
    )
    expect(exportMidi(song({ authors: AUTHORS })).report.map((r) => r.what)).toContain(
      'song metadata other than the title is not represented in this MIDI export',
    )
  })
})
