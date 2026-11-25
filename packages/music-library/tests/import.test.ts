// SPDX-License-Identifier: Apache-2.0
// The import's rules (docs/spec/music-library.md, Import) on small scores.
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
  renameDuplicates,
  secondsOf,
  bpmOf,
  styleEntry,
} from '../scripts/import-core'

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

  it('import names the author from the model and effort as templates do', () => {
    expect(authorName('gpt-6-astra high')).toBe('GPT 6 Astra high')
    expect(authorName('gpt-6-astra xhigh')).toBe('GPT 6 Astra xhigh')
    expect(authorName('gpt-6.1-sol xhigh\n')).toBe('GPT 6.1 Sol xhigh')
    const bytes = libraryFile(score(tune), 'Morning', 'GPT 6.1 Sol xhigh')
    expect(parseMusicFile(bytes).meta).toEqual({ title: 'Morning', composer: 'GPT 6.1 Sol xhigh' })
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
    expect(parseMusicFile(result.files[0]!.bytes).meta).toEqual({ title: 'Hop', composer: author })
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
    expect(authorName('opus-5.5\n')).toBe('Opus 5.5')
    expect(authorName('fable-5.2')).toBe('Fable 5.2')
    const doc = { ...score(tune), meta: { title: 'Song', composer: 'Fable 5.2' } }
    expect(parseMusicFile(libraryFile(doc, 'Song', authorName('opus-5.5'))).meta.composer).toBe(
      'Opus 5.5',
    )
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
      { meta, doc: score(tune, ['F', 'Dm', 'Bb', 'C']), author: authorName('opus-5.5') },
    ]
    const result = addPieces(index, () => score(otherTune), added, new Map([['lofi', lofi]]))
    expect(result.dropped).toEqual([])
    expect(result.files.map((file) => file.id)).toEqual(['lofi-01'])
    const { authors, pieces } = result.catalog
    expect(pieces.map((piece) => [piece.id, piece.name, authors[piece.author]])).toEqual([
      ['lofi-01', 'Song', 'Opus 5.5'],
    ])
    expect(authors).toEqual(['GPT 6.2 Astra max', 'Opus 5.5'])
  })
})
