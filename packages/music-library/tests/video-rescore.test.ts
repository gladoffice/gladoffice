// SPDX-License-Identifier: Apache-2.0
// Dot's MUS4 deliveries (docs/spec/music-library.md, Video scores composed again).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMusicFile, serialize, type MusicDoc } from '@gladoffice/music-core'
import { pieceFile, type LibraryCatalog, type LibraryPiece } from '../src/catalog'
import { readIndex, withTags } from '../scripts/library-files'
import {
  AUTHOR,
  NEON,
  checkDelivery,
  shrinkAllowlist,
  type Library,
} from '../scripts/video-rescore'

const folder = join(import.meta.dirname, '..', 'library')
const library: Library = {
  ...readIndex(folder),
  doc: (id) => parseMusicFile(readFileSync(join(folder, pieceFile(id)))),
}
const NAME = 'gladoffice-dot-MUS4-lane1-b001-delivery-20261217'
const CLEAN = { ok: true, warnings: [], clippedSamples: 0 }
const bytes = (value: string) => new TextEncoder().encode(value)

/** A batch as Dot zips it: each library piece with the new author (its notes edited by `edit`). */
function delivery(ids: string[], edit: (doc: MusicDoc) => void = () => {}) {
  const files: Record<string, Uint8Array> = {}
  for (const id of ids) {
    const doc = library.doc(id)
    doc.meta.authors = [{ name: AUTHOR, role: 'composer' }]
    edit(doc)
    files[`${id}/${id}.gladmusic`] = serialize(doc)
    files[`${id}/${id}.report.json`] = bytes(JSON.stringify(CLEAN))
    files[`${id}/REPORT.md`] = bytes('# Report\n')
  }
  return sealed(files)
}
const sealed = (files: Record<string, Uint8Array>): Record<string, Uint8Array> => {
  const sums = Object.entries(files)
    .filter(([name]) => name !== 'SHA256SUMS')
    .map(([name, data]) => `${createHash('sha256').update(data).digest('hex')}  ${name}`)
  return { ...files, SHA256SUMS: bytes(`${sums.join('\n')}\n`) }
}
const failures = (checked: ReturnType<typeof checkDelivery>) =>
  Object.fromEntries(checked.pieces.map((p) => [p.id, p.problems.join('; ')]))

describe('MUS4 video score deliveries', () => {
  it('a delivery replaces old video scores and keeps every catalogue field but the author', () => {
    const checked = checkDelivery(NAME, delivery(['video-score-001', 'video-score-002']), library)
    expect(checked.problems).toEqual([])
    expect(failures(checked)).toEqual({ 'video-score-001': '', 'video-score-002': '' })
    const { catalog, files } = checked.result!
    expect(files.map((file) => file.id)).toEqual(['video-score-001', 'video-score-002'])
    const fields = (c: Pick<LibraryCatalog, 'authors'>, piece: LibraryPiece) => ({
      ...withTags(piece),
      author: c.authors[piece.author],
      bytes: 0,
    })
    for (const id of ['video-score-001', 'video-score-002']) {
      const old = library.catalog.pieces.find((p) => p.id === id)!
      const now = catalog.pieces.find((p) => p.id === id)!
      expect(fields(catalog, now)).toEqual({ ...fields(library.catalog, old), author: AUTHOR })
      expect(checked.result!.descriptions[id]).toBe(library.descriptions[id])
    }
    expect(catalog.pieces).toHaveLength(library.catalog.pieces.length)
  })

  it('a held piece is left out, not refused', () => {
    const ids = ['video-score-001', 'video-score-002']
    const checked = checkDelivery(NAME, delivery(ids), library, new Set(['video-score-002']))
    expect(failures(checked)).toEqual({ 'video-score-001': '', 'video-score-002': '' })
    expect(checked.result!.files.map((file) => file.id)).toEqual(['video-score-001'])
  })

  it('a piece whose catalogue entry would change, or a near-duplicate, is refused', () => {
    let checked = checkDelivery(
      NAME,
      delivery(['video-score-001'], (doc) => (doc.global.key = 'C major')),
      library,
    )
    expect(failures(checked)['video-score-001']).toMatch(/catalogue entry changes: key/)
    expect(checked.result).toBeUndefined()
    // a library piece of the same style that already has the delivered notes
    const old = library.catalog.pieces.find((p) => p.id === 'video-score-001')!
    const copy = { ...old, id: 'video-score-999', name: 'Copy of the old piece' }
    const withCopy: Library = {
      ...library,
      catalog: { ...library.catalog, pieces: [...library.catalog.pieces, copy] },
      doc: (id) => library.doc(id === copy.id ? old.id : id),
    }
    checked = checkDelivery(NAME, delivery(['video-score-001', 'video-score-002']), withCopy)
    expect(failures(checked)['video-score-001']).toMatch(/^near-duplicate of video-score-999/)
    expect(checked.result!.files.map((file) => file.id)).toEqual(['video-score-002'])
  })

  it('the Neon xhigh and Claude video scores and pieces outside the shard are refused', () => {
    expect(NEON.size).toBe(8)
    const ids = ['video-score-020', 'video-score-087', 'funk-01']
    const checked = checkDelivery(NAME, delivery(ids), library)
    expect(checked.result).toBeUndefined()
    expect(failures(checked)).toEqual({
      'video-score-020': 'composed by Gemini 4 Neon xhigh: never replaced by MUS4',
      'video-score-087': expect.stringMatching(/^by Claude .*, not GPT 6.2 Astra xhigh$/),
      'funk-01': 'not a video score of the library',
    })
  })

  it('an unplayable piece is refused, never waived, and the others of the batch go on', () => {
    const files = delivery(['video-score-001', 'video-score-002'])
    const doc = library.doc('video-score-001')
    doc.meta.authors = [{ name: AUTHOR, role: 'composer' }]
    const track = doc.tracks[0]!
    track.instrument = { preset: 'flute', params: {} }
    // every note in the flute's range, so only the chord makes the track unplayable
    const notes = doc.sections[0]!.bars.flatMap((bar) => bar.notes[track.id] ?? [])
    for (const note of notes)
      if (note.pitch !== null) Object.assign(note, { pitch: 72, chord: undefined })
    notes.find((note) => note.pitch !== null)!.chord = [76]
    files['video-score-001/video-score-001.gladmusic'] = serialize(doc)
    const checked = checkDelivery(NAME, sealed(files), library)
    expect(failures(checked)['video-score-001']).toMatch(/flute: polyphonic/)
    expect(checked.result!.files.map((file) => file.id)).toEqual(['video-score-002'])
  })

  it('a new bar grid, title, author, outside meta or lyrics is refused', () => {
    const cases: [(doc: MusicDoc) => void, RegExp][] = [
      [(doc) => (doc.sections[0]!.bars[2]!.tempo = 33.5), /bar 4 .*film's cuts move/],
      [(doc) => doc.sections[0]!.bars.pop(), /bars, not/],
      [(doc) => (doc.meta.title = 'Another'), /title "Another"/],
      [
        (doc) => (doc.meta.authors = [{ name: 'GPT 6.3 Astra xhigh', role: 'composer' }]),
        /authors/,
      ],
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
      const checked = checkDelivery(NAME, delivery(['video-score-001'], edit), library)
      expect(failures(checked)['video-score-001'], String(problem)).toMatch(problem)
      expect(checked.result).toBeUndefined()
    }
  })

  it('a zip with another name, a WAV, a missing file or a wrong checksum is refused whole', () => {
    const good = delivery(['video-score-001'])
    expect(checkDelivery('MUS4-batch', good, library).problems[0]).toMatch(/is not gladoffice/)
    const wav = sealed({ ...good, 'video-score-001/video-score-001.wav': bytes('RIFF') })
    expect(checkDelivery(NAME, wav, library).problems).toEqual([
      'files that do not belong in a delivery: video-score-001/video-score-001.wav',
    ])
    const short = { ...good }
    delete short['video-score-001/REPORT.md']
    expect(checkDelivery(NAME, sealed(short), library).problems).toEqual([
      'missing: video-score-001/REPORT.md',
    ])
    const tampered = { ...good, 'video-score-001/REPORT.md': bytes('# Changed\n') }
    expect(checkDelivery(NAME, tampered, library).problems).toEqual([
      'video-score-001/REPORT.md: its SHA-256 is not the one SHA256SUMS lists',
    ])
    expect(checkDelivery(NAME, tampered, library).pieces).toEqual([])
  })

  it('an imported piece leaves the playability allowlist', () => {
    const list = { a: { 'x/violin': 'polyphonic held notes' }, b: { 'y/flute': 'leap' } }
    expect(shrinkAllowlist(list, ['a', 'c'])).toEqual({ b: list.b })
  })
})
