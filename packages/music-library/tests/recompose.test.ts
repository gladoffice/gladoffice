// SPDX-License-Identifier: Apache-2.0
// Library pieces composed again (docs/spec/music-library.md, Pieces composed again).
import { describe, expect, it } from 'vitest'
import { serializeText, type MusicDoc } from '@gladoffice/music-core'
import { withTags } from '../scripts/library-files'
import { checkSongs, readLibrary, type Library, type Song } from '../scripts/recompose'

const library = readLibrary()
const entryOf = (id: string) => library.catalog.pieces.find((piece) => piece.id === id)!
const AUTHORS = {
  author: 'Claude Opus 9.9 max',
  // every tested piece is by one author, whoever composed it last
  replaces: library.catalog.authors[entryOf('video-score-001').author]!,
}
const IDS = ['video-score-001', 'video-score-002']

/** Library pieces as new scores with the new author, their notes edited by `edit`. */
function delivery(ids: string[], edit: (doc: MusicDoc) => void = () => {}): Song[] {
  return ids.map((id) => {
    const doc = library.doc(id)
    doc.meta.authors = [{ name: AUTHORS.author, role: 'composer' }]
    edit(doc)
    const report = JSON.stringify({ ok: true, warnings: [], clippedSamples: 0 })
    return { id, score: serializeText(doc), report }
  })
}
const failures = ({ pieces }: ReturnType<typeof checkSongs>) =>
  Object.fromEntries(pieces.map((p) => [p.id, p.problems.join('; ')]))

describe('pieces composed again', () => {
  it('a new score replaces the old one and keeps every catalogue field but the author', () => {
    const songs = delivery(IDS, (doc) => {
      doc.meta.keywords = ['film']
    })
    const checked = checkSongs(songs, library, AUTHORS)
    expect(failures(checked)).toEqual({ 'video-score-001': '', 'video-score-002': '' })
    const { catalog, descriptions, files } = checked.result
    expect(files.map((file) => file.id)).toEqual(IDS)
    for (const id of IDS) {
      const now = catalog.pieces.find((p) => p.id === id)!
      const old = entryOf(id)
      expect(catalog.authors[now.author]).toBe(AUTHORS.author)
      expect(withTags({ ...now, author: 0, bytes: 0 })).toEqual(
        withTags({ ...old, author: 0, bytes: 0 }),
      )
      expect(descriptions[id]).toBe(library.descriptions[id])
    }
    // the file holds the title and the author alone, as every library file
    const file = JSON.parse(new TextDecoder().decode(files[0]!.bytes))
    expect(Object.keys(file.meta).sort()).toEqual(['authors', 'title'])
    expect(catalog.pieces).toHaveLength(library.catalog.pieces.length)
  })

  it('a near-duplicate is refused, the others of the folder go on', () => {
    // a library piece of the same style that already has the delivered notes
    const old = entryOf('video-score-001')
    const copy = { ...old, id: 'video-score-999', name: 'Copy of the old piece' }
    const withCopy: Library = {
      ...library,
      catalog: { ...library.catalog, pieces: [...library.catalog.pieces, copy] },
      doc: (id) => library.doc(id === copy.id ? old.id : id),
    }
    const checked = checkSongs(delivery(IDS), withCopy, AUTHORS)
    expect(failures(checked)['video-score-001']).toMatch(/^near-duplicate of video-score-999/)
    expect(checked.result.files.map((file) => file.id)).toEqual(['video-score-002'])
  })

  it('a piece of another author, or none of the library, is refused', () => {
    const songs = [...delivery(IDS), { ...delivery(IDS)[0]!, id: 'video-score-999' }]
    const checked = checkSongs(songs, library, { ...AUTHORS, replaces: 'Claude Opus 9.9 low' })
    const by = `by ${AUTHORS.replaces}, not Claude Opus 9.9 low`
    expect(failures(checked)).toEqual({
      'video-score-001': by,
      'video-score-002': by,
      'video-score-999': 'not a piece of the library',
    })
    expect(checked.result.files).toEqual([])
  })

  it('an unplayable piece is refused, and so is one without a clean report', () => {
    const songs = delivery(IDS, (doc) => {
      const track = doc.tracks[0]!
      track.instrument = { preset: 'flute', params: {} }
      // plain notes in the flute's range, so only the chord makes the track unplayable
      for (const { bars } of doc.sections)
        for (const { notes } of bars)
          if (notes[track.id])
            notes[track.id] = notes[track.id]!.map(({ pitch, dur, voice, tuplet, grace }) => ({
              pitch: pitch && 72,
              ...(pitch ? { chord: [76] } : {}),
              dur,
              ...(voice ? { voice } : {}),
              ...(tuplet ? { tuplet } : {}),
              ...(grace ? { grace } : {}),
            }))
    })
    songs[1]!.report = 'null'
    const checked = checkSongs(songs, library, AUTHORS)
    expect(failures(checked)['video-score-001']).toMatch(/flute: polyphonic/)
    expect(failures(checked)['video-score-002']).toBe('no report')
  })

  it('a new bar grid, length, key, title, author, outside meta or lyrics is refused', () => {
    const cases: [(doc: MusicDoc) => void, RegExp][] = [
      [(doc) => (doc.sections[0]!.bars[2]!.tempo = 33.5), /bar 4 .*film's cuts move/],
      [(doc) => doc.sections[0]!.bars.pop(), /bars, not/],
      [(doc) => doc.form.push(...doc.form), /seconds .*, over 5 % from /],
      [(doc) => (doc.global.key = 'C major'), /key "C major", not/],
      [
        (doc) => {
          for (const bar of doc.sections.flatMap((s) => s.bars)) {
            if (bar.tempo) bar.tempo += 1
            for (const change of bar.tempoAt ?? []) change.bpm += 1
          }
        },
        /BPM, the description says/,
      ],
      [(doc) => (doc.meta.title = 'Another'), /title "Another"/],
      [(doc) => (doc.meta.description = 'Another song.'), /description "Another song."/],
      [(doc) => (doc.meta.authors![0]!.name = 'Claude Opus 9.9 high'), /authors/],
      [(doc) => (doc.meta.source = 'https://example.org/song'), /meta holds source/],
      [(doc) => (doc.master.gainDb += 1), /master block/],
      [(doc) => (doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }), /has lyrics/],
      [
        (doc) => {
          const bar = doc.sections[0]!.bars.find((b) =>
            Object.values(b.notes).some((events) => events.length),
          )!
          doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
          Object.values(bar.notes).find((events) => events.length)![0]!.lyric = [
            { text: 'la', version: 'en' },
          ]
        },
        /has lyrics/,
      ],
    ]
    for (const [edit, problem] of cases) {
      const checked = checkSongs(delivery(['video-score-001'], edit), library, AUTHORS)
      expect(failures(checked)['video-score-001'], String(problem)).toMatch(problem)
      expect(checked.result.files).toEqual([])
    }
  })
})
