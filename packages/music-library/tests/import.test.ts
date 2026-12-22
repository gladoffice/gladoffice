// SPDX-License-Identifier: Apache-2.0
// The import's rules (docs/spec/music-library.md, Import) on small scores.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  newScore,
  parseMusicFile,
  serialize,
  serializeText,
  type MusicDoc,
  type NoteEvent,
} from '@gladoffice/music-core'
import {
  addPieces,
  authorName,
  fingerprint,
  gateReason,
  instrumentsOf,
  libraryFile,
  nearDuplicates,
  normalizeUse,
  pieceEntry,
  readOutsideScore,
  renameDuplicates,
  secondsOf,
  bpmOf,
  shardKept,
  styleEntry,
} from '../scripts/import-core'
import { readIndex, writeIndex } from '../scripts/library-files'
import { libraryBudget } from '../scripts/budgets.mjs'
import { SHARD_PIECES, type LibraryCatalog } from '../src/catalog'

const quarter = (pitch: number | null): NoteEvent => ({ pitch, dur: { base: 4 } })

/** a score whose melody plays `pitches` four to a bar, with `chords` one per bar */
function score(pitches: number[], chords = ['C', 'Am', 'F', 'G'], title = 'Song'): MusicDoc {
  const doc = newScore(title)
  const bars = Math.max(chords.length, Math.ceil(pitches.length / 4))
  doc.sections[0]!.bars = Array.from({ length: bars }, (_, i) => {
    const notes = pitches.slice(i * 4, i * 4 + 4)
    while (notes.length < 4) notes.push(null as unknown as number)
    return {
      chords: [{ beat: 1, symbol: chords[i % chords.length]! }],
      notes: { melody: notes.map((pitch) => quarter(pitch ?? null)) },
    }
  })
  return doc
}
const text = (doc: MusicDoc) => serializeText(doc)
/** a notes-only score's text in schema 1, as an outside delivery may still write it */
function schema1(schema2: string): string {
  const file = JSON.parse(schema2)
  file.schema = 1
  for (const s of file.sections) {
    const ids = [...new Set(s.bars.flatMap((b: object) => Object.keys(b)))].filter(
      (id) => id !== 'bar',
    ) as string[]
    s.notes = Object.fromEntries(
      ids.map((id) => [id, s.bars.map((b: Record<string, string>) => b[id] ?? null)]),
    )
    s.bars = s.bars.map((b: { bar: string }) => b.bar)
  }
  return JSON.stringify(file, null, 2)
}
const ok = { ok: true, warnings: [], clippedSamples: 0 }
const meta = { id: 'lofi-01', name: 'Song', description: 'A song.', style: 'lofi' }
const tune = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60, 62]
const otherTune = [72, 67, 64, 60, 62, 69, 65, 60, 59, 67, 74, 71, 72, 64, 55, 60]

describe('import', () => {
  it('import takes only pieces whose report is ok, clean and unclipped, and that parse and check', () => {
    const good = text(score(tune))
    expect(gateReason(ok, meta, good)).toHaveProperty('doc')
    expect(gateReason(undefined, meta, good)).toEqual({ reason: 'no report' })
    expect(gateReason({ ...ok, ok: false }, meta, good)).toEqual({ reason: 'report not ok' })
    expect(gateReason({ ...ok, warnings: ['quiet'] }, meta, good)).toEqual({
      reason: '1 warnings',
    })
    expect(gateReason({ ...ok, clippedSamples: 3 }, meta, good)).toEqual({
      reason: 'clipped samples: 3',
    })
    expect(gateReason(ok, { ...meta, name: ' ' }, good)).toEqual({ reason: 'no name' })
    // a schema 1 delivery is converted (tools/gladmusic-schema1.ts), then gated
    expect(gateReason(ok, meta, schema1(good))).toEqual({ doc: parseMusicFile(good) })
    expect(gateReason(ok, meta, '{"format":"gladmusic","schema":3}')).toMatchObject({
      reason: expect.stringMatching(/^does not parse/),
    })
    // a bar one quarter short opens, but check reports it
    const short = score(tune)
    short.sections[0]!.bars[0]!.notes.melody!.pop()
    expect(gateReason(ok, meta, text(short))).toEqual({ reason: 'check: bar-underfull' })
  })

  it('an outside score in the development layout with the old meta reads as the current file', () => {
    const doc = score(tune)
    doc.sections[0]!.bars[0]!.tempo = 90
    doc.meta = {
      title: 'Air',
      authors: [{ name: 'Old Master', role: 'composer' }],
      licenseText: 'Public domain',
      source: 'https://example.org/air',
      transcription: { edition: 'First print', deviations: [] },
    }
    const oldMeta = {
      title: 'Air',
      composer: 'Old Master',
      source: {
        url: 'https://example.org/air',
        license: 'public-domain',
        edition: 'First print',
        deviations: [],
      },
    }
    const current = parseMusicFile(text(doc))
    // the development layout: the model itself, a bar's notes as objects, any schema number
    const development = JSON.stringify({ ...doc, schema: 3, meta: oldMeta })
    expect(readOutsideScore(development)).toEqual(current)
    const compactOldMeta = JSON.stringify({ ...JSON.parse(text(doc)), meta: oldMeta })
    expect(readOutsideScore(compactOldMeta)).toEqual(current)
    // its words: verses with no language, which the piece's list makes lyric versions
    const sung = structuredClone(doc)
    const [first, second] = sung.sections[0]!.bars[0]!.notes.melody!
    first!.lyric = [
      { version: 'haw', text: 'A' },
      { version: 'en', text: 'Fare' },
    ]
    second!.lyric = [
      { version: 'haw', text: 'lo' },
      { version: 'en', text: 'well' },
    ]
    sung.lyrics = { default: 'haw', versions: { haw: { lang: 'haw' }, en: { lang: 'en' } } }
    const verses = structuredClone({ ...doc, schema: 3, meta: oldMeta }) as Record<string, any>
    const [one, two] = verses.sections[0].bars[0].notes.melody
    one.lyric = [{ text: 'A' }, { text: 'Fare', verse: 2 }]
    two.lyric = [{ text: 'lo' }, { text: 'well', verse: 2 }]
    expect(readOutsideScore(JSON.stringify(verses), ['haw', 'en'])).toEqual(
      parseMusicFile(text(sung)),
    )
    // one language: every verse is in it
    const german = structuredClone(sung)
    german.sections[0]!.bars[0]!.notes.melody![0]!.lyric = [
      { version: 'de', text: 'A' },
      { version: 'de', verse: 2, text: 'Fare' },
    ]
    german.sections[0]!.bars[0]!.notes.melody![1]!.lyric = [
      { version: 'de', text: 'lo' },
      { version: 'de', verse: 2, text: 'well' },
    ]
    german.lyrics = { default: 'de', versions: { de: { lang: 'de' } } }
    expect(readOutsideScore(JSON.stringify(verses), ['de'])).toEqual(parseMusicFile(text(german)))
  })

  it('import refuses a delivery with a preset or a parameter this version does not have', () => {
    const file = JSON.parse(text(score(tune)))
    file.tracks[0].instrument.params.wobble = 1
    expect(gateReason(ok, meta, JSON.stringify(file))).toEqual({ reason: 'check: unused-param' })
    file.tracks[0].instrument = { preset: 'gone', params: {} }
    expect(gateReason(ok, meta, JSON.stringify(file))).toEqual({ reason: 'check: unknown-preset' })
  })

  it('import names the author from the model and effort as templates do', () => {
    expect(authorName('gpt-6-astra high')).toBe('GPT 6 Astra high')
    expect(authorName('gpt-6-astra xhigh')).toBe('GPT 6 Astra xhigh')
    expect(authorName('gpt-6.1-sol xhigh\n')).toBe('GPT 6.1 Sol xhigh')
    const bytes = libraryFile(score(tune), 'Morning', 'GPT 6.1 Sol xhigh')
    expect(parseMusicFile(bytes).meta).toEqual({
      title: 'Morning',
      authors: [{ name: 'GPT 6.1 Sol xhigh', role: 'composer' }],
    })
  })

  it('the import refuses a Claude name without its effort', () => {
    expect(authorName('fable-5.2 medium')).toBe('Claude Fable 5.2 medium')
    expect(() => authorName('fable-5.2')).toThrow(/Claude <Family> <version> <effort>/)
    expect(() => authorName('claude')).toThrow()
  })

  it('import keeps one piece of each near-duplicate pair within a style', () => {
    const a = fingerprint(score(tune))
    const copy = fingerprint(score(tune.map((pitch) => pitch + 5)))
    const other = fingerprint(score(otherTune, ['Dm', 'G', 'Em', 'A']))
    const sameChords = fingerprint(score(otherTune.slice().reverse()))
    const dropped = nearDuplicates([
      { id: 'lofi-02', style: 'lofi', print: copy },
      { id: 'lofi-01', style: 'lofi', print: a },
      { id: 'lofi-03', style: 'lofi', print: other },
      { id: 'jazz-01', style: 'jazz', print: copy },
      { id: 'lofi-04', style: 'lofi', print: sameChords },
    ])
    // a transposed copy is the same melody; the earlier id stays
    expect(dropped.map(({ id, like }) => [id, like])).toEqual([
      ['lofi-02', 'lofi-01'],
      ['lofi-04', 'lofi-01'],
    ])
    expect(dropped[0]!.melody).toBe(1)
    // the same progression alone is enough
    expect(dropped[1]!.melody).toBeLessThan(0.15)
    expect(dropped[1]!.chords).toBeGreaterThanOrEqual(0.5)
  })

  it('the track marked as the tune is compared, and a guess at the tune drops no piece', () => {
    const bells = [96, 91, 89, 93, 98, 91, 88, 95, 96, 89, 93, 86, 91, 98, 95, 88]
    /** the lead below a bell line that every piece shares */
    const under = (lead: number[], name: string, chords: string[]) => {
      const doc = score(lead, chords)
      const melody = doc.tracks.find((track) => track.id === 'melody')!
      melody.name = name
      doc.tracks.push({ ...melody, id: 'bells', name: 'Bells' })
      doc.sections[0]!.bars.forEach((bar, i) => {
        bar.notes.bells = bells.slice(i * 4, i * 4 + 4).map(quarter)
      })
      return fingerprint(doc)
    }
    const other = ['Dm', 'G', 'Em', 'A']
    const pieces = (name: string, second: number[], chords: string[]) => [
      { id: 'lofi-01', style: 'lofi', print: under(tune, name, ['C', 'Am', 'F', 'G']) },
      { id: 'lofi-02', style: 'lofi', print: under(second, name, chords) },
    ]
    // marked: the leads differ, so the shared bells do not matter; the same lead is still found
    expect(nearDuplicates(pieces('Main melody (flute)', otherTune, other))).toEqual([])
    expect(nearDuplicates(pieces('Main melody (flute)', tune, other))).toMatchObject([
      { id: 'lofi-02', like: 'lofi-01', melody: 1, look: false },
    ])
    // not marked: the bells are taken for the tune, so the pair is only listed
    expect(nearDuplicates(pieces('Flute', otherTune, other))).toMatchObject([
      { id: 'lofi-02', like: 'lofi-01', melody: 1, look: true },
    ])
    // the chords need no tune
    expect(nearDuplicates(pieces('Flute', otherTune, ['C', 'Am', 'F', 'G']))).toMatchObject([
      { id: 'lofi-02', look: false },
    ])
  })

  it('import renames a later duplicate name to a distinct title, the same on every run', () => {
    const pieces = [
      { id: 'tango-03', name: 'Paper Boats' },
      { id: 'ambient-01', name: 'Paper Boats' },
      { id: 'lofi-07', name: 'paper boats ' },
      { id: 'lofi-08', name: 'Rain' },
    ]
    const renames = renameDuplicates(pieces)
    expect(renames.map((entry) => entry.id)).toEqual(['lofi-07', 'tango-03'])
    const names = new Set(
      pieces.map((p) => (renames.find((r) => r.id === p.id)?.to ?? p.name).trim().toLowerCase()),
    )
    expect(names.size).toBe(4)
    for (const entry of renames) expect(entry.to).toMatch(/^Paper Boats \w+$/i)
    expect(renameDuplicates([...pieces].reverse())).toEqual(renames)
    // a new title never takes a name another piece already has
    const taken = renameDuplicates([
      { id: 'a', name: 'Glow' },
      { id: 'b', name: 'Glow' },
      ...['Reprise', 'Revisited', 'Variation', 'Encore', 'Echoes', 'Afterglow', 'Interlude'].map(
        (word, i) => ({ id: `c${i}`, name: `Glow ${word}` }),
      ),
    ])
    expect(taken).toEqual([{ id: 'b', from: 'Glow', to: 'Glow Refrain' }])
  })

  it('import computes instruments from the score and normalises uses', () => {
    // epiano melody, pad, pluck arpeggio, bass, and kick, snare and hat as one value
    expect(instrumentsOf(newScore())).toEqual(['epiano', 'pad', 'pluck', 'bass', 'drums'])
    expect(['social', 'Social Media', 'product', 'demo', 'work', 'Vlog'].map(normalizeUse)).toEqual(
      ['social-media', 'social-media', 'product-demo', 'product-demo', 'study', 'vlog'],
    )
    const doc = score(tune)
    // four 4/4 bars at 100 BPM
    expect(secondsOf(doc)).toBe(9.6)
    const entry = pieceEntry(
      doc,
      {
        ...meta,
        moods: ['Warm', 'warm', 'calm'],
        uses: ['social', 'social media'],
        loopable: true,
      },
      2,
      1234,
    )
    expect(entry).toMatchObject({
      moods: ['warm', 'calm'],
      uses: ['social-media'],
      loop: true,
      bpm: 100,
      key: 'C major',
      meter: '4/4',
      author: 2,
      bytes: 1234,
    })
    expect(styleEntry({ id: 'celtic', name: 'Celtic', group: 'world', region: 'Europe' })).toEqual({
      id: 'celtic',
      name: 'Celtic',
      group: 'world',
      region: 'europe',
      places: ['ireland', 'scotland', 'celtic'],
    })
    expect(() => styleEntry({ id: 'new-world', name: 'New', group: 'world', region: 'X' })).toThrow(
      /names no places/,
    )
  })

  it('import measures length through the tempo map and names the main tempo', () => {
    // a slow two-bar introduction (40 BPM), then fourteen quick bars in 2/2 at 240 BPM
    const doc = score([...tune, ...tune, ...tune, ...tune])
    const bars = doc.sections[0]!.bars
    bars[2] = { ...bars[2]!, tempo: 240, timeSig: [2, 2] }
    doc.global.bpm = 40
    // 2 bars of 4 beats at 40 BPM (12 s) and 14 bars of 4 beats at 240 BPM (14 s)
    expect(secondsOf(doc)).toBe(26)
    expect(bpmOf(doc)).toBe(240)
    expect(pieceEntry(doc, meta, 0, 1)).toMatchObject({ bpm: 240, seconds: 26 })
    // without changes: the opening tempo, to a whole number
    const plain = score(tune)
    plain.global.bpm = 33.000015
    expect(bpmOf(plain)).toBe(33)
  })

  it('import writes files that parse and serialize to the same bytes', () => {
    const bytes = libraryFile(score(tune), 'Morning', 'GPT 6 Astra high')
    expect(serialize(parseMusicFile(bytes))).toEqual(bytes)
  })

  it('import --add takes new pieces into the library as it stands and keeps every other piece', () => {
    const docs = new Map<string, MusicDoc>([
      ['lofi-01', score(tune)],
      ['lofi-02', score(otherTune, ['Dm', 'G', 'Em', 'A'], 'Rain')],
    ])
    const lofi = { id: 'lofi', name: 'Lo-fi', group: 'background' }
    const index = {
      catalog: {
        authors: ['GPT 6 Astra high', 'Johann Pachelbel'],
        styles: [styleEntry(lofi)],
        pieces: [
          pieceEntry(docs.get('lofi-01')!, meta, 0, 100),
          pieceEntry(docs.get('lofi-02')!, { ...meta, id: 'lofi-02', name: 'Rain' }, 0, 120),
        ],
      },
      descriptions: { 'lofi-01': 'A song.', 'lofi-02': 'Rain.' },
    }
    const definitions = new Map([
      ['lofi', lofi],
      ['kids', { id: 'kids', name: "Children's", group: 'other' }],
    ])
    const hop = [67, 64, 72, 60, 65, 69, 62, 71, 74, 67, 60, 64, 69, 65, 72, 62]
    const author = 'Claude Opus 5.5 xhigh'
    const added = [
      {
        meta: { id: 'lofi-03', name: 'Copy', description: 'A copy.', style: 'lofi' },
        doc: score(tune.map((pitch) => pitch + 2)),
        author,
      },
      {
        meta: {
          id: 'kids-01',
          name: 'Hop',
          description: 'Hop.',
          style: 'kids',
          moods: ['Playful'],
          uses: ['kids'],
        },
        doc: score(hop, ['F', 'C', 'G7', 'C']),
        author,
      },
    ]
    const library = (id: string) => docs.get(id)!
    const result = addPieces(index, library, added, definitions)
    // a transposed copy of a library piece of its style is dropped
    expect(result.dropped).toEqual([expect.objectContaining({ id: 'lofi-03', like: 'lofi-01' })])
    expect(result.files.map((file) => file.id)).toEqual(['kids-01'])
    expect(parseMusicFile(result.files[0]!.bytes).meta).toEqual({
      title: 'Hop',
      authors: [{ name: author, role: 'composer' }],
    })
    // the authors list grows in sort order; every other piece keeps its entry and author
    const { authors, styles, pieces } = result.catalog
    expect(authors).toEqual([author, 'GPT 6 Astra high', 'Johann Pachelbel'])
    for (const [i, before] of index.catalog.pieces.entries()) {
      expect({ ...pieces[i]!, author: 0 }).toEqual({ ...before, author: 0 })
      expect(authors[pieces[i]!.author]).toBe('GPT 6 Astra high')
    }
    expect(pieces[2]).toMatchObject({
      id: 'kids-01',
      name: 'Hop',
      style: 'kids',
      moods: ['playful'],
    })
    expect(authors[pieces[2]!.author]).toBe(author)
    // the new style joins in display order (Background before Genres)
    expect(styles.map((style) => [style.id, style.group])).toEqual([
      ['lofi', 'background'],
      ['kids', 'other'],
    ])
    expect(result.descriptions).toEqual({ ...index.descriptions, 'kids-01': 'Hop.' })
    // a second run replaces the piece: the same result
    const again = addPieces(
      { catalog: result.catalog, descriptions: result.descriptions },
      (id) => (id === 'kids-01' ? parseMusicFile(result.files[0]!.bytes) : library(id)),
      added,
      definitions,
    )
    expect(again).toEqual(result)
    // a name another piece already has is refused
    const taken = [{ ...added[1]!, meta: { ...added[1]!.meta, name: 'rain ' } }]
    expect(() => addPieces(index, library, taken, definitions)).toThrow(/"rain" is taken/i)
  })

  it("import reads Duet's report, names a piece's author from its MODEL and replaces a piece of the same id", () => {
    // Duet's reports keep the render's clipped-sample count in `level`
    const duet = { ok: true, warnings: [], level: { clippedSamples: 0, peakDb: -1.3 } }
    const good = text(score(tune))
    expect(gateReason(duet, meta, good)).toHaveProperty('doc')
    expect(gateReason({ ...duet, level: { clippedSamples: 2 } }, meta, good)).toEqual({
      reason: 'clipped samples: 2',
    })
    expect(gateReason({ ok: true, warnings: [] }, meta, good)).toEqual({
      reason: 'clipped samples: undefined',
    })
    // any model name is taken; the delivery's own composer never reaches the library
    expect(authorName('opus-5.5 medium\n')).toBe('Claude Opus 5.5 medium')
    expect(authorName('claude-fable-5.2 medium')).toBe('Claude Fable 5.2 medium')
    const doc = {
      ...score(tune),
      meta: { title: 'Song', authors: [{ name: 'Fable 5.2', role: 'composer' }] },
    }
    expect(
      parseMusicFile(libraryFile(doc, 'Song', authorName('opus-5.5 medium'))).meta.authors,
    ).toEqual([{ name: 'Claude Opus 5.5 medium', role: 'composer' }])
    // a piece of the same id replaces the library's: its name stays free for it, and the
    // author list follows
    const lofi = { id: 'lofi', name: 'Lo-fi', group: 'background' }
    const index = {
      catalog: {
        authors: ['GPT 6.2 Astra max'],
        styles: [styleEntry(lofi)],
        pieces: [pieceEntry(score(otherTune), meta, 0, 100)],
      },
      descriptions: { 'lofi-01': 'A song.' },
    }
    const added = [
      { meta, doc: score(tune, ['F', 'Dm', 'Bb', 'C']), author: authorName('opus-5.5 medium') },
    ]
    const result = addPieces(index, () => score(otherTune), added, new Map([['lofi', lofi]]))
    expect(result.dropped).toEqual([])
    expect(result.files.map((file) => file.id)).toEqual(['lofi-01'])
    const { authors, pieces } = result.catalog
    expect(pieces.map((piece) => [piece.id, piece.name, authors[piece.author]])).toEqual([
      ['lofi-01', 'Song', 'Claude Opus 5.5 medium'],
    ])
    expect(authors).toEqual(['Claude Opus 5.5 medium', 'GPT 6.2 Astra max'])
  })

  it('import writes a video score into the shard and checks it against the main library and the shard', () => {
    const video = {
      ...meta,
      id: 'video-score-001',
      name: 'Opening Titles',
      collection: 'video-score',
    }
    const good = text(score(otherTune, ['Dm', 'G', 'Em', 'A']))
    expect(gateReason(ok, video, good)).toHaveProperty('doc')
    expect(gateReason(ok, { ...video, collection: 'trailers' }, good)).toEqual({
      reason: 'unknown collection trailers',
    })
    const lofi = { id: 'lofi', name: 'Lo-fi', group: 'background' }
    const docs = new Map<string, MusicDoc>([
      ['lofi-01', score(tune)],
      ['video-score-001', score(otherTune, ['Dm', 'G', 'Em', 'A'], 'Opening Titles')],
    ])
    const entry = pieceEntry(docs.get('video-score-001')!, video, 1, 90)
    expect(entry).toMatchObject({ id: 'video-score-001', style: 'lofi', collection: 'video-score' })
    const index = {
      catalog: {
        authors: ['GPT 6.2 Astra max', 'GPT 6.2 Astra xhigh'],
        styles: [styleEntry(lofi)],
        pieces: [pieceEntry(docs.get('lofi-01')!, meta, 0, 100), entry],
      },
      descriptions: { 'lofi-01': 'A song.', 'video-score-001': 'Titles.' },
    }
    const author = 'GPT 6.2 Astra xhigh'
    const added = (id: string, doc: MusicDoc, name = id) => ({
      meta: { ...video, id, name, description: 'New.' },
      doc,
      author,
    })
    const definitions = new Map([['lofi', lofi]])
    const result = addPieces(
      index,
      (id) => docs.get(id)!,
      [
        // too close to a main piece of its style, and to a video score of its style
        added('video-score-002', score(tune.map((pitch) => pitch + 2))),
        added(
          'video-score-003',
          score(
            otherTune.map((pitch) => pitch - 3),
            ['Dm', 'G', 'Em', 'A'],
          ),
        ),
        added(
          'video-score-004',
          score(
            [67, 64, 72, 60, 65, 69, 62, 71, 74, 67, 60, 64, 69, 65, 72, 62],
            ['F', 'C', 'G7', 'C'],
          ),
          'Hop',
        ),
      ],
      definitions,
    )
    expect(result.dropped.map((entry) => [entry.id, entry.like])).toEqual([
      ['video-score-002', 'lofi-01'],
      ['video-score-003', 'video-score-001'],
    ])
    expect(result.catalog.pieces.find((piece) => piece.id === 'video-score-004')).toMatchObject({
      collection: 'video-score',
    })
    // a name the main library or the shard has is refused
    for (const name of ['song', 'Opening titles '])
      expect(() =>
        addPieces(
          index,
          (id) => docs.get(id)!,
          [
            added(
              'video-score-005',
              score(
                [67, 64, 72, 60, 65, 69, 62, 71, 74, 67, 60, 64, 69, 65, 72, 62],
                ['Bb', 'Eb', 'F', 'Gm'],
              ),
              name,
            ),
          ],
          definitions,
        ),
      ).toThrow(/is taken/)

    // the shard's files beside the main ones, and read back as one library
    const library = mkdtempSync(join(tmpdir(), 'gladoffice-shard-'))
    try {
      const sizes = writeIndex(result.catalog, result.descriptions, library)
      const read = (path: string) => JSON.parse(readFileSync(join(library, path), 'utf8'))
      const main = read('catalog.json') as LibraryCatalog
      const shard = read('video/catalog.json') as LibraryCatalog
      expect(main.pieces.map((piece) => piece.id)).toEqual(['lofi-01'])
      expect(main.authors).toEqual(['GPT 6.2 Astra max'])
      expect(main.shards).toEqual([{ collection: 'video-score', path: 'video/', pieces: 2 }])
      expect(shard.pieces.map((piece) => piece.id)).toEqual(['video-score-004', 'video-score-001'])
      expect(shard.authors).toEqual([author])
      expect(shard.styles).toEqual([])
      expect(Object.keys(read('search.json').descriptions)).toEqual(['lofi-01'])
      expect(read('video/search.json').descriptions).toEqual({
        'video-score-004': 'New.',
        'video-score-001': 'Titles.',
      })
      expect(sizes.shards.map((s) => s.path)).toEqual(['video/'])
      for (const path of ['video/catalog.json', 'video/search.json', 'video/i18n/fr.json'])
        expect(libraryBudget(path), path).toBe(libraryBudget(path.slice('video/'.length)))
      const back = readIndex(library)
      expect(back.descriptions).toEqual(result.descriptions)
      const byId = (c: Pick<LibraryCatalog, 'authors' | 'pieces'>) =>
        Object.fromEntries(
          c.pieces.map(({ tags: _, ...p }) => [p.id, { ...p, author: c.authors[p.author] }]),
        )
      expect(byId(back.catalog)).toEqual(byId(result.catalog))
      // a library without video scores has no shard folder and no `shards`
      writeIndex(
        { ...result.catalog, pieces: result.catalog.pieces.filter((p) => !p.collection) },
        result.descriptions,
        library,
      )
      expect(read('catalog.json').shards).toBeUndefined()
      expect(() => read('video/catalog.json')).toThrow()
    } finally {
      rmSync(library, { recursive: true, force: true })
    }
  })

  it('writeIndex makes as many classical shards as SHARD_PIECES need and refuses a full video shard', () => {
    const { catalog, descriptions } = readIndex()
    const clones = (collection: string, n: number) => {
      const model = catalog.pieces.find((piece) => piece.collection === collection)!
      return Array.from({ length: n }, (_, i) => ({ ...model, id: `${model.id}-${i}` }))
    }
    const others = catalog.pieces.filter((piece) => piece.collection !== 'classical')
    const library = mkdtempSync(join(tmpdir(), 'gladoffice-shards-'))
    const read = (path: string) => readFileSync(join(library, path), 'utf8')
    try {
      for (const [n, sizes] of [
        [2400, [1200, 1200]],
        [2401, [1200, 1200, 1]],
      ] as const) {
        writeIndex(
          { ...catalog, pieces: [...others, ...clones('classical', n)] },
          descriptions,
          library,
        )
        const refs = (JSON.parse(read('catalog.json')) as LibraryCatalog).shards!.filter(
          (shard) => shard.collection === 'classical',
        )
        expect(refs.map((ref) => ref.pieces)).toEqual(sizes)
        // the folders of the previous generation are gone
        expect(
          readdirSync(library)
            .filter((name) => name.startsWith('classical'))
            .sort(),
        ).toEqual(refs.map((ref) => ref.path.slice(0, -1)).sort())
      }
      // the same pieces under another order of authors make the same folders
      const paths = () =>
        (JSON.parse(read('catalog.json')) as LibraryCatalog).shards!.map((s) => s.path)
      const written = paths()
      const authors = [...catalog.authors].reverse()
      const pieces = [...others, ...clones('classical', 2401)].map((piece) => ({
        ...piece,
        author: authors.indexOf(catalog.authors[piece.author]!),
      }))
      writeIndex({ ...catalog, authors, pieces }, descriptions, library)
      expect(paths()).toEqual(written)
      const before = read('catalog.json')
      expect(() =>
        writeIndex(
          { ...catalog, pieces: [...catalog.pieces, ...clones('video-score', SHARD_PIECES + 1)] },
          descriptions,
          library,
        ),
      ).toThrow(`video/: more than ${SHARD_PIECES} pieces`)
      expect(read('catalog.json')).toBe(before)
    } finally {
      rmSync(library, { recursive: true, force: true })
    }
  }, 300_000)

  it("a full import keeps the shard's pieces its jobs do not have", () => {
    const lofi = { id: 'lofi', name: 'Lo-fi', group: 'background' }
    const shardPiece = pieceEntry(
      score(otherTune, undefined, 'Opening Titles'),
      { ...meta, id: 'video-score-001', name: 'Opening Titles', collection: 'video-score' },
      1,
      90,
    )
    const index = {
      catalog: {
        authors: ['GPT 6.2 Astra max', 'GPT 6.2 Astra xhigh'],
        styles: [styleEntry(lofi)],
        pieces: [
          pieceEntry(score(tune), meta, 0, 100),
          shardPiece,
          { ...shardPiece, id: 'video-score-002', name: 'Closing Titles' },
        ],
      },
      descriptions: {
        'lofi-01': 'A song.',
        'video-score-001': 'Titles.',
        'video-score-002': 'End.',
      },
    }
    // the source has lofi-01 and video-score-002 again: only video-score-001 is kept as it is
    const kept = shardKept(index, new Set(['lofi-01', 'video-score-002']))
    expect(kept).toEqual([
      { piece: shardPiece, author: 'GPT 6.2 Astra xhigh', description: 'Titles.' },
    ])
    // a kept piece's name is reserved: the source piece with it is renamed
    const renames = renameDuplicates(
      [{ id: 'lofi-07', name: 'opening titles' }],
      kept.map(({ piece }) => piece.name),
    )
    expect(renames).toEqual([
      { id: 'lofi-07', from: 'opening titles', to: expect.stringMatching(/^opening titles \w+$/) },
    ])
  })
})
