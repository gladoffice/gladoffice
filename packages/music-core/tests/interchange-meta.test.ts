// SPDX-License-Identifier: Apache-2.0
// The song's metadata in MusicXML, ABC and MIDI (docs/spec/music/interchange.md, Song
// metadata; docs/format/README.md, Common metadata › In other formats).
import { describe, expect, it } from 'vitest'
import {
  exportAbc,
  exportMidi,
  exportMusicXml,
  importAbc,
  importMidi,
  importMusicXml,
  newScore,
  parseMusicFile,
  serializeText,
  type MusicDoc,
} from '../src'

/** a one-track SMF whose track name is `name`, with one note */
function smfNamed(name: string): number[] {
  const text = [...new TextEncoder().encode(name)]
  const track = [0, 0xff, 3, text.length, ...text, 0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0]
  const end = [0, 0xff, 0x2f, 0]
  const body = [...track, ...end]
  const len = [0, 0, 0, body.length]
  return [...'MThd']
    .map((c) => c.charCodeAt(0))
    .concat(
      [0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0],
      [...'MTrk'].map((c) => c.charCodeAt(0)),
      len,
      body,
    )
}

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
      description: 'Rain & sea',
      keywords: ['folk'],
      transcription: { deviations: [] },
    })
    const { text } = exportMusicXml(doc)
    expect(text).toContain(
      '<identification><creator type="composer">Ann Lee</creator><creator type="lyricist">Bo &amp; Co</creator><creator type="author">Cy</creator><rights>CC-BY-4.0</rights><source>https://example.org/harbour</source><miscellaneous><miscellaneous-field name="description">Rain &amp; sea</miscellaneous-field></miscellaneous></identification>',
    )
    const back = (await importMusicXml(text, { defaultMix: false })).doc
    // keywords and the transcription have no place in MusicXML
    expect(back.meta).toEqual({
      title: 'Harbour Song',
      authors: AUTHORS,
      license: 'CC-BY-4.0',
      source: 'https://example.org/harbour',
      description: 'Rain & sea',
    })
    // licence text, when no SPDX expression says the terms
    const word = await importMusicXml(exportMusicXml(song({ licenseText: 'Proprietary' })).text)
    expect(word.doc.meta).toMatchObject({ licenseText: 'Proprietary' })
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

  it('an imported title or name XML cannot hold is cleaned, so the saved song reopens', () => {
    const reopen = (doc: MusicDoc) => parseMusicFile(serializeText(doc)).meta
    const abc = importAbc(
      'X:1\nT:Sea\u0001 Song\nC:Ann\u0002 Lee\nM:4/4\nL:1/4\nK:C\nc d e f|\n',
    ).doc
    expect(abc.meta.title).toBe('Sea Song')
    expect(abc.meta.authors).toEqual([{ name: 'Ann Lee', role: 'composer' }])
    expect(reopen(abc).title).toBe('Sea Song')
    const only = importAbc('X:1\nT:\u0001\nM:4/4\nL:1/4\nK:C\nc d e f|\n').doc
    // nothing left: ABC's own fallback
    expect(reopen(only).title).toBe('Score')
    // a MIDI track name and a title given by the caller
    const midi = importMidi(Uint8Array.from(smfNamed('Tide\u0003 Waltz')), {}).doc
    expect(midi.meta.title).toBe('Tide Waltz')
    expect(reopen(midi).title).toBe('Tide Waltz')
    expect(importMidi(Uint8Array.from(smfNamed('x')), { title: 'A\u0007B' }).doc.meta.title).toBe(
      'AB',
    )
  })

  it('musicxml and abc report the metadata they cannot hold as lost', () => {
    const lost = (r: { what: string }[]) =>
      r.map((n) => n.what).filter((w) => /metadata|authors/.test(w))
    expect(lost(exportMusicXml(song({ authors: AUTHORS, source: 'x' })).report)).toEqual([])
    expect(
      lost(exportMusicXml(song({ description: 'd', keywords: ['k'], language: ['en'] })).report),
    ).toEqual(['song metadata not represented in MusicXML: keywords, language'])
    // one <rights>: with a license, the licence text is lost
    expect(
      lost(exportMusicXml(song({ license: 'MIT', licenseText: 'See NOTICE' })).report),
    ).toEqual(['song metadata not represented in MusicXML: licenseText'])
    expect(lost(exportAbc(song({ authors: [{ name: 'Ann', role: 'composer' }] })).report)).toEqual(
      [],
    )
    expect(lost(exportAbc(song({ authors: AUTHORS, license: 'MIT' })).report)).toEqual([
      'song metadata not represented in ABC: license',
      'song authors other than composers are not represented in ABC',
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
