// SPDX-License-Identifier: Apache-2.0
// Classical pieces (docs/spec/music-library.md, Classical pieces; music.md, Classical and
// public-domain imports).
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkScore,
  composersText,
  durationTicks,
  importMusicXml,
  parseMusicFile,
  serializeText,
  type LyricVersions,
  type MusicDoc,
} from '@gladoffice/music-core'
import { readEvents, writeEvents } from '@gladoffice/music-core/file-text'
import { classicalStyleId, pieceFile } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { servedCatalog, servedSearch } from './served'
import { readIndex, writeIndex } from '../scripts/library-files'
import { labelled } from '../scripts/tags'
import {
  AI_TRANSCRIBED,
  addClassical,
  aiPrint,
  classicalMetas,
  classicalProblems,
  classicalStyles,
  checkVerification,
  lyricLanguages,
  renameTracks,
  VERIFICATIONS,
} from '../scripts/classical'
import { selectReadyEncodings } from '../scripts/classical-batches'
import { partNames } from '../scripts/part-names'

const PACKAGE = join(import.meta.dirname, '..')
const ID = 'classical-pachelbel-canon'
const canon = (): MusicDoc =>
  parseMusicFile(readFileSync(join(PACKAGE, 'library', 'pieces', `${ID}.gladmusic`)))
const record = JSON.parse(
  readFileSync(join(PACKAGE, 'classical', `${ID}.repairs.json`), 'utf8'),
) as {
  repairs: { part: string; bar: number }[]
  remainingDisagreements: {
    strictCanon: { remainingDisagreements: unknown[] }
    groundStrictRemainingDisagreements: unknown[]
    continuoBassRemainingDisagreements: unknown[]
    additionalManuscriptReadings: unknown[]
    seiffertRemainingDisagreements: { part: string; bar: number }[]
  }
  mutedContinuoLongBars: { bar: number }[]
}

describe('classical pieces', () => {
  it('ready encoding selection excludes OMR, deferred, unusable and already imported pieces', () => {
    const row = (id: string, status = 'needs review') => ({ id, status })
    expect(
      selectReadyEncodings('top200', [
        row('bach-air'),
        row('pachelbel-canon'),
        row('traditional-mo-li-hua'),
        row('okano-furusato'),
        row('traditional-sakura'),
        row('vivaldi-spring-1', 'deferred to Beta (cross-check failed)'),
        row('unavailable', 'no usable source'),
      ]),
    ).toEqual([row('bach-air')])
    expect(
      selectReadyEncodings('top500', [
        row('tarrega-lagrima', 'converted; needs review'),
        row('waiting'),
        row('blocked', 'source ready (import blocked)'),
      ]),
    ).toEqual([row('tarrega-lagrima', 'converted; needs review')])
  })

  it('ready encodings keep their recorded issues pending without weakening other classical imports', () => {
    const doc = canon()
    delete doc.meta.transcription!.deviations[0]!.explained
    const review = {
      ownerDecision: '2026-10-26' as const,
      batch: 'top200' as const,
      status: 'pending' as const,
      scoreIssues: checkScore(doc),
      deviations: structuredClone(doc.meta.transcription!.deviations),
    }
    expect(classicalProblems(doc, review)).toEqual([])
    expect(classicalProblems(doc).length).toBeGreaterThan(0)
    doc.meta.transcription!.deviations.push({ kind: 'dropped', what: 'new unreviewed loss' })
    expect(classicalProblems(doc, review).length).toBeGreaterThan(0)
    const nonFree = canon()
    nonFree.meta.license = 'CC-BY-4.0'
    expect(classicalProblems(nonFree, review)).toContain('licence CC-BY-4.0')
    doc.global.bpm = -1
    expect(classicalProblems(doc, review)).toContain('check: param-range')
  })

  it('the two ready encoding batches ship 231 scores with work, period and source credits', () => {
    const metas = classicalMetas().filter(
      (meta) => meta.work && !/^bulk\d/.test(meta.from) && !meta.aiTranscribedFrom,
    )
    expect(metas).toHaveLength(231)
    const batches = { top200: 0, top500: 0 }
    for (const meta of metas) {
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      const sourceRecord = JSON.parse(
        readFileSync(join(PACKAGE, 'classical', `${meta.id}.repairs.json`), 'utf8'),
      )
      batches[sourceRecord.review.batch as keyof typeof batches]++
      expect(sourceRecord.work).toBe(meta.work)
      expect(sourceRecord.composer).toBe(composersText(doc.meta))
      expect(sourceRecord.credits.length).toBeGreaterThan(0)
      expect(sourceRecord.pd.publication_verified).toBe(true)
      expect(sourceRecord.review.scoreIssues).toEqual(checkScore(doc))
      expect(sourceRecord.review.deviations).toEqual(doc.meta.transcription!.deviations)
      expect(classicalProblems(doc, sourceRecord.review), meta.id).toEqual([])
      expect(doc.meta.transcription!.record).toContain(`${meta.id}.repairs.json`)
      expect(meta.moods!.length).toBeGreaterThan(0)
    }
    expect(batches).toEqual({ top200: 144, top500: 87 })
  })
  it('the Canon parses, names its sources and licences, and has no unexplained deviation', () => {
    const doc = canon()
    const source = doc.meta.transcription!
    expect(composersText(doc.meta)).toBe('Johann Pachelbel')
    expect(doc.meta.source).toContain('1022928') // Bonds, CC0
    expect(doc.meta.license).toBe('CC0-1.0')
    expect(source.others?.map((other) => [other.url.split('/').at(-1), other.license])).toEqual([
      ['44549', 'public-domain'], // Seiffert 1929
      ['346264', 'public-domain'], // the Berlin manuscript
    ])
    expect(source.record).toMatch(new RegExp(`/classical/${ID}\\.repairs\\.json$`))
    expect(existsSync(join(PACKAGE, 'classical', `${ID}.repairs.json`))).toBe(true)
    expect(classicalProblems(doc)).toEqual([])
    expect(source.deviations.filter((d) => !d.explained?.trim())).toEqual([])

    // every repair and every remaining difference of the record has its explained deviation
    const of = (kind: string, text: string) =>
      source.deviations.filter((d) => d.kind === kind && d.what.includes(text))
    const left = record.remainingDisagreements
    expect(of('differs', 'strict canon')).toHaveLength(
      left.strictCanon.remainingDisagreements.length,
    )
    expect(of('differs', 'repeating ground')).toHaveLength(
      left.groundStrictRemainingDisagreements.length,
    )
    expect(of('differs', 'lowest keyboard note')).toHaveLength(
      left.continuoBassRemainingDisagreements.length,
    )
    expect(of('differs', 'manuscript and Seiffert (reading')).toHaveLength(
      left.additionalManuscriptReadings.length,
    )
    const seiffert = new Set(left.seiffertRemainingDisagreements.map((d) => `${d.part} ${d.bar}`))
    expect(
      new Set(of('differs', 'differ from the Seiffert OMR').map((d) => `${d.part} ${d.measure}`)),
    ).toEqual(seiffert)
    expect(of('dropped', 'both hands rest')).toHaveLength(record.mutedContinuoLongBars.length)
    const repaired = of('repaired', '')
    for (const repair of record.repairs.filter((r) => !r.part.startsWith('Continuo')))
      expect(
        repaired.some((d) => {
          const [, first, last] = /^bars? (\d+)(?:–(\d+))?/.exec(d.what) ?? []
          return (
            d.part === repair.part &&
            repair.bar >= Number(first) &&
            repair.bar <= Number(last ?? first)
          )
        }),
        `${repair.part} ${repair.bar}`,
      ).toBe(true)
  })

  it('a classical piece with an unexplained deviation or a non-free source is refused', () => {
    const doc = canon()
    doc.meta.transcription!.deviations[0] = {
      ...doc.meta.transcription!.deviations[0]!,
      explained: ' ',
    }
    expect(classicalProblems(doc)).toEqual([expect.stringMatching(/^deviation 0 unexplained/)])
    const other = canon()
    other.meta.transcription!.others![0]!.license = 'CC-BY' as 'CC0'
    expect(classicalProblems(other)).toEqual(['licence CC-BY'])
    const bare = canon()
    delete bare.meta.source
    expect(classicalProblems(bare)).toEqual(['no meta.source'])
  })

  it('the Canon is a strict canon over the ground except its final cadence', () => {
    const doc = canon()
    const bars = doc.sections[0]!.bars
    const id = new Map(doc.tracks.map((track) => [track.name, track.id]))
    const events = (bar: number, part: string) =>
      (bars[bar - 1]!.notes[id.get(part)!] ?? [])
        .filter((e) => !e.grace)
        .map((e) => [e.pitch, e.chord ?? null, e.dur, e.tie === true])
    const CADENCE = 113 // the final cadence: bars 113-114
    expect(bars).toHaveLength(CADENCE + 1)
    for (let bar = 1; bar < CADENCE; bar++) {
      if (bar > 4)
        expect(events(bar, 'Violin II'), `II ${bar}`).toEqual(events(bar - 4, 'Piano (Violin I)'))
      if (bar > 8)
        expect(events(bar, 'Violin III'), `III ${bar}`).toEqual(events(bar - 8, 'Piano (Violin I)'))
      expect(events(bar, 'Cello'), `cello ${bar}`).toEqual(events(((bar - 1) % 4) + 1, 'Cello'))
    }
    // the cadence as the manuscript and Seiffert print it: one note, then rests
    for (const part of ['Piano (Violin I)', 'Violin II', 'Violin III', 'Cello']) {
      const [first, ...rest] = events(CADENCE, part)
      expect(first![0], part).not.toBeNull()
      expect(
        [...rest, ...events(CADENCE + 1, part)].every((e) => e[0] === null),
        part,
      ).toBe(true)
    }
  })

  it("the Canon's harpsichord bass is the ground except its muted bars and the final cadence", () => {
    const doc = canon()
    const bars = doc.sections[0]!.bars
    const id = new Map(doc.tracks.map((track) => [track.name, track.id]))
    const muted = new Set(record.mutedContinuoLongBars.flatMap(({ bar }) => [2 * bar - 1, 2 * bar]))
    // the lowest sounding pitch at a tick of the bar
    const lowest = (bar: number, part: string, tick: number) => {
      const at: Record<number, number> = {}
      let low: number | null = null
      for (const e of bars[bar - 1]!.notes[id.get(part)!] ?? []) {
        const voice = e.voice ?? 1
        const start = at[voice] ?? 0
        const end = start + durationTicks(e.dur)
        if (e.pitch !== null && !e.grace && start <= tick && tick < end)
          low = Math.min(low ?? 999, e.pitch, ...(e.chord ?? []))
        at[voice] = end
      }
      return low
    }
    const differ: number[] = []
    for (let bar = 1; bar <= bars.length; bar++)
      for (const tick of [0, 96])
        if (lowest(bar, 'Continuo left hand', tick) !== lowest(bar, 'Cello', tick)) differ.push(bar)
    expect([...new Set(differ)]).toEqual([...[...muted].sort((a, b) => a - b), 113])
    expect(lowest(113, 'Continuo left hand', 0)).toBe(lowest(113, 'Cello', 0)! - 12)
  })

  it('the Canon is Canon in D, its section Canon and its piano track keeps Violin I in its name', () => {
    const doc = canon()
    expect(doc.meta.title).toBe('Canon in D')
    // the Violin I part plays on piano, named so on purpose (owner, 2026-10-25)
    expect(doc.tracks.map((track) => track.name)).toEqual([
      'Piano (Violin I)',
      'Violin II',
      'Violin III',
      'Cello',
      'Continuo right hand',
      'Continuo left hand',
    ])
    expect(doc.tracks[0]!.instrument.preset).toBe('piano')
    // a presentation change in the record, not a note change
    const presentation = (record as unknown as { presentation: unknown[] }).presentation
    expect(presentation).toEqual([
      expect.objectContaining({ track: 'track1', from: 'Violin I', to: 'Piano (Violin I)' }),
      expect.objectContaining({ section: 'score', from: 'Canon in D restored', to: 'Canon' }),
    ])
    expect(doc.sections.map((section) => section.name)).toEqual(['Canon'])
    const meta = classicalMetas().find((m) => m.id === ID)!
    const unnamed = { ...meta, trackNames: { track1: 'Something else' } }
    expect(() => renameTracks(canon(), unnamed, record)).toThrow(/presentation/)
    const section = { ...meta, sectionNames: { score: 'Something else' } }
    expect(() => renameTracks(canon(), section, record)).toThrow(/presentation/)
  })

  it('classical tracks are named by their parts, never by the instrument that plays them', () => {
    const named = (tracks: [string, string][]) =>
      partNames(tracks.map(([name, preset]) => ({ name, preset })))
    // a part played on another instrument, named so on purpose, stays as it is
    expect(named([['Piano (Violin I)', 'piano']])).toEqual(['Piano (Violin I)'])
    // a keyboard part's staves: alone, the hands; beside other keyboard parts, owned
    expect(
      named([
        ['Piano 1', 'piano'],
        ['Piano 2', 'piano'],
      ]),
    ).toEqual(['Right hand', 'Left hand'])
    expect(
      named([
        ['鋼琴 1', 'piano'],
        ['鋼琴 2', 'piano'],
      ]),
    ).toEqual(['Right hand', 'Left hand'])
    expect(
      named([
        ['Orgel 1', 'organ'],
        ['Orgel 2', 'organ'],
        ['Orgel 3', 'organ'],
      ]),
    ).toEqual(['Right hand', 'Left hand', 'Pedal'])
    expect(
      named([
        ['Singstimme', 'choir'],
        ['Pianoforte 1', 'piano'],
        ['Pianoforte 2', 'piano'],
      ]),
    ).toEqual(['Voice', 'Right hand', 'Left hand'])
    expect(
      named([
        ['Flute', 'flute'],
        ['Harp 1', 'harp'],
        ['Harp 2', 'harp'],
      ]),
    ).toEqual(['Flute', 'Harp right hand', 'Harp left hand'])
    // LilyPond ids, languages, keys, plurals, punctuation
    expect(
      named([
        ['up:VA', 'piano'],
        ['downII:', 'piano'],
        ['down:', 'piano'],
      ]),
    ).toEqual(['Right hand', 'Left hand 2', 'Left hand'])
    expect(
      named([
        ['violiniI:one', 'violin'],
        ['Violino II.', 'stringSection'],
        ['Bratsche', 'viola'],
        ['Violoncelli', 'cello'],
        ['Kontrabass', 'doubleBass'],
        ['바이올린, 1st Violins', 'stringSection'],
        ['Bb Clarinet 1', 'clarinet'],
        ['Horn in F 3', 'frenchHorn'],
        ['Timpani in D, A', 'timpani'],
        ['2 Oboes', 'clarinet'],
        ['Corni di Bassetto.', 'clarinet'],
      ]),
    ).toEqual([
      'Violin I',
      'Violin II',
      'Viola',
      'Cello',
      'Double bass',
      'Violin I',
      'Clarinet 1',
      'Horn 3',
      'Timpani',
      'Oboe',
      'Basset horn',
    ])
    // parts of one name keep the keys that tell them apart, else are numbered
    expect(
      named([
        ['A Clarinet', 'clarinet'],
        ['B♭ Clarinet', 'clarinet'],
      ]),
    ).toEqual(['Clarinet in A', 'Clarinet in B♭'])
    expect(
      named([
        ['Violin', 'violin'],
        ['Violin', 'violin'],
        ['Horn in F', 'frenchHorn'],
        ['Horn in F', 'frenchHorn'],
      ]),
    ).toEqual(['Violin I', 'Violin II', 'Horn I', 'Horn II'])
    // a bass voice beside other voices; an orchestral Basso stays
    expect(
      named([
        ['Soprano.', 'choir'],
        ['Basso.', 'choir'],
      ]),
    ).toEqual(['Soprano', 'Bass'])
    expect(
      named([
        ['Violino I', 'violin'],
        ['Basso', 'cello'],
      ]),
    ).toEqual(['Violin I', 'Basso'])
    // the part named in two languages (OpenScore Lieder, Greisengesang) is not another instrument
    expect(
      named([
        ['Singstimme (Voice)', 'choir'],
        ['Piano', 'piano'],
      ]),
    ).toEqual(['Voice', 'Piano'])
    // a name that says nothing of a part is left for trackNames
    expect(
      named([
        ['Carmen', 'choir'],
        ['one:', 'flute'],
      ]),
    ).toEqual(['Carmen', 'one'])
  })

  it('a deliberate trackNames override survives the part-name rules', () => {
    // the record's override is kept verbatim, even where a rule would rewrite or number it
    expect(
      partNames([
        { name: 'Piano (Violin I)', preset: 'piano', fixed: true },
        { name: 'Violino II.', preset: 'violin' },
        { name: 'Continuo RH', preset: 'harpsichord', fixed: true },
        { name: 'Violin', preset: 'violin', fixed: true },
        { name: 'Violin', preset: 'violin' },
      ]),
    ).toEqual(['Piano (Violin I)', 'Violin II', 'Continuo RH', 'Violin', 'Violin'])
    // the import applies every trackNames override over the part names
    for (const meta of classicalMetas()) {
      if (!meta.trackNames) continue
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      for (const [id, name] of Object.entries(meta.trackNames))
        expect(doc.tracks.find((track) => track.id === id)?.name, `${meta.id}/${id}`).toBe(name)
    }
    expect(canon().tracks[0]!.name).toBe('Piano (Violin I)')
  })

  it('every classical track name is a part name, and only names changed (owner, 2026-11-02)', () => {
    const instruments =
      /\b(?:acoustic grand|grand piano|pianoforte|pizzicato strings|tinkle bell|track \d)|\(|:|^(?:up|down|upper|lower|rh|lh|one|two|p\d)\b/i
    for (const meta of classicalMetas()) {
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      for (const track of doc.tracks)
        // a trackNames override in the record is chosen on purpose ("Piano (Violin I)")
        if (meta.trackNames?.[track.id] !== track.name)
          expect(instruments.test(track.name), `${meta.id}: ${track.name}`).toBe(false)
    }
    // every piece file is parsed: about 1,600
  }, 300_000)

  it('classical pieces are in the catalogue with their composer as author', () => {
    const catalog = servedCatalog()
    const metas = classicalMetas()
    expect(metas.map((meta) => meta.id)).toContain(ID)
    for (const meta of metas) {
      const piece = catalog.pieces.find((p) => p.id === meta.id)!
      expect(piece).toMatchObject({
        name: meta.name,
        style: classicalStyleId(meta.style),
        moods: meta.moods,
      })
      expect(catalog.styles.find((style) => style.id === piece.style)).toMatchObject({
        group: 'classical',
      })
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      expect(catalog.authors[piece.author]).toBe(composersText(doc.meta))
      expect(doc.meta.title).toBe(meta.name)
    }
    expect(classicalStyles(catalog.styles, metas)).toEqual(catalog.styles)
    // every piece file is parsed: about 1,600
  }, 300_000)

  /** In `dir`, the library's index without the piece files, and `id`'s own file as its source. */
  function toAddAgain(dir: string, id: string) {
    const library = join(dir, 'library')
    cpSync(join(PACKAGE, 'library'), library, {
      recursive: true,
      filter: (path) => !path.includes(`${sep}pieces${sep}`),
    })
    const meta = classicalMetas().find((m) => m.id === id)!
    const source = join(dir, 'source')
    const score = join(source, meta.from)
    mkdirSync(dirname(score), { recursive: true })
    copyFileSync(join(PACKAGE, 'library', pieceFile(id)), score)
    // files placed from a pack are read-only, and a copy keeps the mode
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) chmodSync(join(entry.parentPath, entry.name), 0o644)
    return { library, meta, source, score }
  }

  it('a classical piece added again keeps the language the library gave its words', () => {
    const dir = mkdtempSync(join(tmpdir(), 'classical-'))
    try {
      const id = 'classical-araujo-salve-regina'
      const { library, source, score } = toAddAgain(dir, id)
      const inLang = (lang: string) =>
        readFileSync(score, 'utf8').replace(
          /"und": \{"lang": "[^"]+"\}/,
          `"und": {"lang": "${lang}"}`,
        )
      const file = join(library, pieceFile(id))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, inLang('la'))
      writeFileSync(score, inLang('und'))
      const lang = () => parseMusicFile(readFileSync(file)).lyrics!.versions.und!.lang
      addClassical(source, library, [id])
      expect(lang()).toBe('la')
      // the full import empties the folder first
      const languages = lyricLanguages(library)
      rmSync(file)
      addClassical(source, library, [id], languages)
      expect(lang()).toBe('la')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 300_000)

  it('a classical piece added again keeps its two languages as two lyric versions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'classical-'))
    try {
      const id = 'classical-araujo-salve-regina'
      const { library, source, score } = toAddAgain(dir, id)
      // every syllable twice: as verse 1 and 2 in the source, as versions in the library
      const withWords = (second: { version: string; verse?: number }, lyrics: LyricVersions) => {
        const doc = parseMusicFile(readFileSync(score))
        const first = lyrics.default
        const bars = doc.sections.flatMap((section) => section.bars)
        for (const event of bars.flatMap((bar) => Object.values(bar.notes).flat()))
          event.lyric = event.lyric?.flatMap((l) => [
            { ...l, version: first },
            { ...l, ...second },
          ])
        return serializeText({ ...doc, lyrics })
      }
      const split = withWords(
        { version: 'en' },
        { default: 'la', versions: { la: { lang: 'la' }, en: { lang: 'en' } } },
      )
      const verses = withWords(
        { version: 'und', verse: 2 },
        { default: 'und', versions: { und: { lang: 'und' } } },
      )
      const file = join(library, pieceFile(id))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, split)
      writeFileSync(score, verses)
      addClassical(source, library, [id])
      const { lyrics, sections } = parseMusicFile(readFileSync(file))
      expect({ lyrics, sections }).toEqual({
        lyrics: parseMusicFile(split).lyrics,
        sections: parseMusicFile(split).sections,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 300_000)

  it('a classical piece added again keeps the tags and uses its labels gave it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'classical-'))
    try {
      const id = 'classical-hill-happy-birthday'
      const { library, meta, source } = toAddAgain(dir, id)
      const { catalog, descriptions } = readIndex(library)
      const pieces = catalog.pieces.map((piece) =>
        piece.id === id ? labelled(piece, { id, tags: ['wedding'], addUses: ['ad'] }) : piece,
      )
      writeIndex({ ...catalog, pieces }, descriptions, library)
      addClassical(source, library, [id])
      const entry = readIndex(library).catalog.pieces.find((piece) => piece.id === id)!
      expect(entry.uses).toEqual([...meta.uses!, 'ad'])
      expect(entry.tags).toContain('wedding')
      expect(entry.tags).not.toContain('birthday')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    // it re-adds a piece to a copy of the whole library: slow with ~640 classical pieces
  }, 300_000)

  it("a classical description is the listener's, with the source note kept beside it", () => {
    const { descriptions } = servedSearch()
    const archive = /PDMX|MuseScore|Mutopia|OpenScore|measure ordinals|\(CC0\)|public-domain\)/
    for (const meta of classicalMetas()) {
      expect(meta.sourceNote?.trim(), meta.id).toBeTruthy()
      expect(meta.description, meta.id).not.toMatch(archive)
      expect(meta.description.length, meta.id).toBeLessThanOrEqual(240)
      expect(descriptions[meta.id], meta.id).toBe(meta.description)
    }
  })

  it('every classical piece says how its notes were verified', () => {
    for (const meta of classicalMetas()) expect(VERIFICATIONS, meta.id).toContain(meta.verification)
    const [meta] = classicalMetas().filter((m) => m.id === ID)
    expect(() => checkVerification({ ...meta!, verification: undefined! })).toThrow(/verification/)
  })

  it('an AI-transcribed piece names one print in its meta and record, and only in tier 1 or 2', () => {
    const [meta] = classicalMetas().filter((m) => m.id === ID)
    const print = 'Christmas Carols New and Old, Novello, Ewer and Co., pp. 164-165'
    const ai = { ...meta!, aiTranscribedFrom: print, verification: 'single-source' as const }
    expect(aiPrint(meta!, {})).toBeUndefined()
    expect(aiPrint(ai, { aiTranscription: { print, tier: 2 } })).toBe(print)
    expect(() => aiPrint(ai, {})).toThrow(/same AI-read print/)
    expect(() => aiPrint(meta!, { aiTranscription: { print, tier: 1 } })).toThrow(/same/)
    expect(() => aiPrint(ai, { aiTranscription: { print: 'another', tier: 1 } })).toThrow(/same/)
    expect(() => aiPrint(ai, { aiTranscription: { print, tier: 3 } })).toThrow(/tier 1 or 2/)
    expect(() =>
      aiPrint({ ...ai, verification: 'curated' }, { aiTranscription: { print, tier: 1 } }),
    ).toThrow(/cross-checked or single-source/)
    for (const m of classicalMetas().filter((m) => m.aiTranscribedFrom)) {
      const own = JSON.parse(
        readFileSync(join(PACKAGE, 'classical', `${m.id}.repairs.json`), 'utf8'),
      )
      expect(aiPrint(m, own), m.id).toBe(m.aiTranscribedFrom)
      const piece = parseMusicFile(readFileSync(join(PACKAGE, 'library', pieceFile(m.id))))
      expect(piece.meta.description, m.id).toBe(`${AI_TRANSCRIBED}: ${m.aiTranscribedFrom}.`)
      const entry = servedCatalog().pieces.find((p) => p.id === m.id)
      expect(entry?.aiTranscribedFrom, m.id).toBe(m.aiTranscribedFrom)
    }
  })

  it("an AI-transcribed piece's MusicXML download says it was transcribed by AI from its print", async () => {
    const files = new LibraryFiles(
      async (url) =>
        new Response(readFileSync(join(PACKAGE, 'library', url.split('/library/')[1]!))),
    )
    const pieces = servedCatalog().pieces.filter((p) => p.aiTranscribedFrom)
    expect(pieces.length).toBeGreaterThan(0)
    for (const piece of pieces) {
      expect(piece.score, piece.id).toBeUndefined()
      const { doc } = await importMusicXml(await files.musicXml(piece))
      expect(doc.meta.description, piece.id).toBe(`${AI_TRANSCRIBED}: ${piece.aiTranscribedFrom}.`)
    }
  })

  it('classical key corrections are listed in the record and change no notes', () => {
    const catalog = servedCatalog()
    const keyOf = (id: string) => catalog.pieces.find((p) => p.id === id)!.key
    expect(keyOf('classical-beethoven-moonlight-1')).toBe('C# minor')
    expect(keyOf('classical-beethoven-moonlight-3')).toBe('C# minor')
    expect(keyOf('classical-chopin-prelude-20')).toBe('C minor')
    expect(keyOf('classical-satie-gymnopedie-1')).toBe('D major')
    const corrected = classicalMetas().filter((meta) => meta.key)
    expect(corrected.length).toBeGreaterThan(50)
    for (const meta of corrected) {
      const file = join(PACKAGE, 'classical', `${meta.id}.repairs.json`)
      const entry = (
        JSON.parse(readFileSync(file, 'utf8')) as {
          presentation: { field?: string; from: string; to: string; why?: string }[]
        }
      ).presentation.find((e) => e.field === 'key')!
      expect(entry, meta.id).toMatchObject({ to: meta.key })
      expect(entry.why, meta.id).toBeTruthy()
      expect(keyOf(meta.id)).toBe(meta.key)
    }
    // a key the record does not list is refused
    const moonlight = classicalMetas().find((m) => m.id === 'classical-beethoven-moonlight-1')!
    const doc = parseMusicFile(
      readFileSync(join(PACKAGE, 'library', 'pieces', `${moonlight.id}.gladmusic`)),
    )
    const listed = {
      presentation: [
        { field: 'key', from: 'E major', to: 'C# minor', why: 'four sharps, C# minor' },
      ],
    }
    const before = { ...doc, global: { ...doc.global, key: 'E major' } }
    const after = renameTracks(before, { ...moonlight, key: 'C# minor' }, listed)
    expect(after.global.key).toBe('C# minor')
    // the notes and the later bars are the source's
    expect(after.sections).toEqual(before.sections)
    expect(() => renameTracks(before, { ...moonlight, key: 'G# minor' }, listed)).toThrow(
      /presentation/,
    )
  })

  it('owner overrides are corrected deviations that name the owner decision', () => {
    let overrides = 0
    for (const meta of classicalMetas()) {
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${meta.id}.gladmusic`)),
      )
      const record = JSON.parse(
        readFileSync(join(PACKAGE, 'classical', `${meta.id}.repairs.json`), 'utf8'),
      ) as { review?: { deviations: unknown[] } }
      for (const row of doc.meta.transcription?.deviations ?? []) {
        if (!row.explained?.startsWith('owner override')) continue
        overrides++
        expect(row.kind, meta.id).toBe('corrected')
        expect(row.explained, meta.id).toMatch(
          /^owner override, owner decision \d{4}-\d{2}-\d{2}: \S/,
        )
        expect(row.measure, meta.id).toBeGreaterThan(0)
        expect(row.what, meta.id).toMatch(/print/)
        if (record.review) expect(record.review.deviations, meta.id).toContainEqual(row)
      }
    }
    expect(overrides).toBeGreaterThanOrEqual(5)
    // every piece file is parsed: about 2,000
  }, 300_000)

  it("the owner's percussion overrides of 2026-11-10 play on the print's instruments", () => {
    const piece = (id: string) =>
      parseMusicFile(readFileSync(join(PACKAGE, 'library', 'pieces', `classical-${id}.gladmusic`)))
    const bars = (doc: MusicDoc) => doc.sections.flatMap((section) => section.bars)
    const keys = (doc: MusicDoc, id: string) => {
      const out: Record<number, number> = {}
      for (const bar of bars(doc))
        for (const event of bar.notes[id] ?? [])
          for (const key of event.pitch === null ? [] : [event.pitch].flat())
            out[key] = (out[key] ?? 0) + 1
      return out
    }
    const track = (doc: MusicDoc, id: string) => doc.tracks.find((t) => t.id === id)
    const overridden = (doc: MusicDoc) =>
      doc.meta.transcription!.deviations.filter((row) =>
        row.explained?.startsWith('owner override, owner decision 2026-11-10:'),
      )
    // Beethoven 9/IV: the Alla marcia's 10 strokes on the bass drum, no hi-hat track
    const ninth = piece('beethoven-symphony-9-4')
    expect(track(ninth, 'track37')).toBeUndefined()
    expect(ninth.tracks.some((t) => t.instrument.preset === 'hiHat')).toBe(false)
    expect(keys(ninth, 'track23')).toEqual({ 35: 234 })
    for (const n of [332, 334, 336, 343])
      expect(
        bars(ninth)[n - 1]!.notes.track23!.some((e) => e.pitch === 35),
        `bar ${n}`,
      ).toBe(true)
    // Carmen: the "Tom Toms" part is the Tambour de Basque
    const carmen = piece('bizet-carmen-habanera')
    expect(track(carmen, 'track11')).toMatchObject({
      name: 'Tambourine',
      instrument: { preset: 'tambourine' },
    })
    expect(keys(carmen, 'track11')).toEqual({ 54: 162 })
    // Danse macabre bar 189 on the triangle, no crash-cymbal track
    const danse = piece('saint-saens-danse-macabre')
    expect(track(danse, 'track24')).toBeUndefined()
    expect(keys(danse, 'track13')).toEqual({ 81: 188 })
    expect(bars(danse)[188]!.notes.track13!.filter((e) => e.pitch !== null)).toHaveLength(1)
    // Jupiter bar 246: no mute triangle
    const jupiter = piece('holst-jupiter')
    expect(track(jupiter, 'track31')).toBeUndefined()
    for (const id of ['track20', 'track29', 'track30', 'track32'])
      expect(Object.keys(keys(jupiter, id)), id).not.toContain('80')
    expect(keys(jupiter, 'track20')).toEqual({ 81: 154 })
    // William Tell: the Gran Cassa is an unpitched bass drum
    const tell = piece('rossini-william-tell')
    expect(track(tell, 'track15')).toMatchObject({
      name: 'Bass drum',
      instrument: { preset: 'kickDrum' },
    })
    expect(keys(tell, 'track15')).toEqual({ 35: 225 })
    for (const doc of [ninth, carmen, danse, jupiter, tell]) expect(overridden(doc)).toHaveLength(1)
  })

  it("Happy Birthday is the 1896 print's melody and piano part, split only at the upbeats (owner, 2026-12-03)", () => {
    const id = 'classical-hill-happy-birthday'
    const doc = parseMusicFile(readFileSync(join(PACKAGE, 'library', 'pieces', `${id}.gladmusic`)))
    const bars = doc.sections.flatMap((section) => section.bars)
    expect(doc.global).toMatchObject({ key: 'G major', timeSig: [3, 4] })
    expect(composersText(doc.meta)).toBe('Mildred J. Hill')
    expect(doc.meta.source).toBe('https://archive.org/details/SongStoriesForTheKindergarten')
    expect(doc.meta.licenseText).toBe('Public domain')
    const record = JSON.parse(
      readFileSync(join(PACKAGE, 'classical', `${id}.repairs.json`), 'utf8'),
    )
    expect(classicalProblems(doc, record.review)).toEqual([])
    // the melody as it is sung: 25 notes, the four upbeats two eighths each
    const melody = bars.flatMap((bar) => bar.notes.track1 ?? []).filter((e) => e.pitch !== null)
    const [D4, E4, Fs4, G4, A4, B4, C5, D5] = [62, 64, 66, 67, 69, 71, 72, 74]
    expect(melody.map((e) => e.pitch)).toEqual([
      ...[D4, D4, E4, D4, G4, Fs4],
      ...[D4, D4, E4, D4, A4, G4],
      ...[D4, D4, D5, B4, G4, Fs4, E4],
      ...[C5, C5, B4, G4, A4, G4],
    ])
    expect(melody.map((e) => durationTicks(e.dur) / 24).join(' ')).toBe(
      '1 1 2 2 2 4 1 1 2 2 2 4 1 1 2 2 2 2 2 1 1 2 2 2 4',
    )
    const words = melody.map((e) => e.lyric?.find((l) => l.version === 'en')?.text ?? '').join(' ')
    expect(words).toBe(
      'Hap py birth day to you Hap py birth day to you Hap py birth day dear friend  Hap py birth day to you',
    )
    // the piano part is the print's (record, transcription) once the split upbeats are joined
    const print = [
      ['D4/4', 'r/4'],
      ['B3+E4/4 D4/4 B3+G4/4', 'D3/2 D3/4 v2: G2/2.'],
      ['C4+F#4/2 D4/4', 'D3/2 D3/4 v2: A2/2.'],
      ['C4+E4/4 D4/4 C4+A4/4', 'D2+D3/2 D2+D3/4'],
      ['B3+G4/2 B3+D4/4', 'G2+D3/2 G2+G3/4'],
      ['D5/4 B4/4 G4/4 v2: D4+G4/2 D4/4', 'B2+G3/2 B2+G3/4'],
      ['D4+F#4/4 C4+E4/4 C4+C5/4', 'C3+G3/2 A2+E3+A3/4'],
      ['B4/4 G4/4 A4/4 v2: D4/2 C4/4', 'D3/2 D3+F#3/4'],
      ['B3+G4/2', 'G2+D3+G3/2'],
    ]
    const plain = (text: string) =>
      writeEvents(readEvents(text), 'G major').replace(/;(mf|fermata)/g, '')
    expect(bars).toHaveLength(print.length)
    bars.forEach((bar, n) => {
      const right = plain(writeEvents(bar.notes.track2!, 'G major')).replace(
        /(\S+)\/8 \1\/8$/,
        '$1/4',
      )
      expect(right, `bar ${n} right hand`).toBe(plain(print[n]![0]!))
      expect(plain(writeEvents(bar.notes.track3!, 'G major')), `bar ${n} left hand`).toBe(
        plain(print[n]![1]!),
      )
    })
  })
})
