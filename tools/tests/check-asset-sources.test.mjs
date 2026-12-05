// SPDX-License-Identifier: Apache-2.0
// docs/spec/assets-sources.md (Approved content sources, Acceptance).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  bannedLicence,
  checkAll,
  checkPicture,
  checkPiece,
  checkScoreSource,
  checkSoundSource,
  extractSoundSources,
  normaliseLicence,
  parseSources,
  readSources,
  repoRoot,
} from '../check-asset-sources.mjs'

const sources = readSources()

test("the repository's music, sound and picture records all name approved sources", () => {
  const { problems, counts } = checkAll()
  assert.deepEqual(problems, [])
  // a moved file or a broken extractor must not turn the guard into a pass
  assert.ok(counts.music >= 232, `${counts.music} scores`)
  assert.ok(counts.sound >= 70, `${counts.sound} sound sources`)
  assert.ok(counts.picture >= 30000, `${counts.picture} pictures`)
})

test('the tables of this file parse into sources of four kinds', () => {
  const kinds = new Set(sources.map((s) => s.kind))
  assert.deepEqual([...kinds].sort(), ['model', 'music', 'picture', 'sound'])
  const ids = sources.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length, 'ids are unique')
  for (const s of sources) {
    assert.ok(s.recordedAs.length > 0, `${s.id} is recorded as something`)
    assert.ok(s.licences.length > 0, `${s.id} names a licence`)
    for (const licence of s.licences) {
      assert.ok(['cc0', 'public-domain', 'unrestricted'].includes(licence), `${s.id}: ${licence}`)
    }
  }
  // the sources the owner named
  for (const id of ['openscore', 'mutopia', 'imslp', 'pdmx']) {
    assert.ok(ids.includes(id), id)
  }
  const parsed = parseSources(
    [
      '### Music scores',
      '| Id | Source |',
      '| --- | --- |',
      '| `a-b` | A | `cc0` | c | `x.org`, `y.org/z` |',
    ].join('\n'),
  )
  assert.deepEqual(parsed, [
    { id: 'a-b', kind: 'music', name: 'A', licences: ['cc0'], recordedAs: ['x.org', 'y.org/z'] },
  ])
})

test('a music record from a source not on the list fails', () => {
  const ok = {
    url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1',
    license: 'public-domain',
    edition: 'Mutopia',
  }
  assert.deepEqual(checkScoreSource(ok, sources, 'p'), [])
  const bad = { url: 'https://example.org/scores/1', license: 'CC0', edition: 'x' }
  const problems = checkScoreSource(bad, sources, 'p')
  assert.equal(problems.length, 1)
  assert.match(problems[0], /p: .*example\.org.*not on the approved list/)
  const noUrl = checkScoreSource({ license: 'CC0', edition: 'x' }, sources, 'p')
  assert.equal(noUrl.length, 1)
  // a piece's meta: the URL in source, the licence beside it, the others in transcription;
  // a second source of a piece restored from several is checked like the first
  const meta = { source: ok.url, licenseText: 'Public domain', transcription: { deviations: [] } }
  assert.deepEqual(checkPiece('classical-x', meta, sources), [])
  assert.equal(
    checkPiece(
      'classical-x',
      { ...meta, transcription: { deviations: [], others: [bad] } },
      sources,
    ).length,
    1,
  )
  assert.equal(checkPiece('classical-x', { ...meta, licenseText: 'CC-BY-4.0' }, sources).length, 2)
})

test('a music record with a licence its source does not allow fails', () => {
  const mutopia = { url: 'https://www.mutopiaproject.org/x', license: 'CC0', edition: 'x' }
  assert.match(checkScoreSource(mutopia, sources, 'p')[0], /licence "CC0".*mutopia/)
  const openscore = {
    url: 'https://github.com/OpenScore/Lieder/blob/x/y.mxl',
    license: 'public-domain',
    edition: 'x',
  }
  assert.match(checkScoreSource(openscore, sources, 'p')[0], /licence "public-domain".*openscore/)
  assert.deepEqual(checkScoreSource({ ...openscore, license: 'CC0' }, sources, 'p'), [])
  assert.equal(
    checkScoreSource({ ...openscore, license: 'CC-BY-4.0' }, sources, 'p').length >= 1,
    true,
  )
  assert.equal(checkScoreSource({ ...openscore, license: undefined }, sources, 'p').length, 1)
})

test('a one-item source admits only its exact item and its one piece', () => {
  const url = 'https://archive.org/details/SongStoriesForTheKindergarten'
  const item = {
    source: url,
    licenseText: 'Public domain',
    transcription: { edition: 'Song Stories for the Kindergarten, 1896', deviations: [] },
  }
  assert.deepEqual(checkPiece('classical-hill-happy-birthday', item, sources), [])
  const other = checkPiece('classical-hill-other-song', item, sources)
  assert.equal(other.length, 1)
  assert.match(other[0], /only for classical-hill-happy-birthday/)
  for (const source of [`${url}-volume-2`, `${url}#imslp.org`, `${url}?x=imslp.org`])
    for (const piece of ['classical-hill-happy-birthday', 'classical-hill-other-song'])
      assert.match(
        checkPiece(piece, { ...item, source }, sources)[0] ?? '',
        /not on the approved list/,
        `${piece} ${source}`,
      )
})

test('a PDMX score without its MuseScore id fails', () => {
  const ok = { url: 'https://musescore.com/score/4013426', license: 'CC0', edition: 'PDMX v9' }
  assert.deepEqual(checkScoreSource(ok, sources, 'p'), [])
  assert.deepEqual(checkScoreSource({ ...ok, license: 'public-domain' }, sources, 'p'), [])
  const noId = checkScoreSource({ ...ok, url: 'https://musescore.com/score/' }, sources, 'p')
  assert.equal(noId.length, 1)
  assert.match(noId[0], /MuseScore score id/)
})

test('a source text naming CC-BY or share-alike fails', () => {
  for (const text of [
    'CC-BY 4.0',
    'cc by-sa 3.0',
    'CC BY-NC',
    'Creative Commons Attribution 4.0',
    'licensed share-alike',
    'non-commercial use only',
    'CC-BY-ND',
  ]) {
    assert.ok(bannedLicence(text), text)
  }
  for (const text of [
    'CC0 1.0 Universal',
    'Creative Commons 0',
    'Public Domain Mark 1.0',
    'CC0 / Unlicense public domain',
    'OpenScore Lieder',
  ]) {
    assert.ok(!bannedLicence(text), text)
  }
  assert.match(checkSoundSource('Freesound CC-BY: a flute', sources, 's')[0], /s: .*CC-BY/)
  const record = {
    url: 'https://musescore.com/score/1',
    license: 'CC0',
    edition: 'PDMX; CC BY-SA 4.0 arrangement',
  }
  assert.match(checkScoreSource(record, sources, 'p').join('\n'), /CC BY-SA/)
  assert.equal(normaliseLicence('cc-zero'), 'cc0')
  assert.equal(normaliseLicence('CC0-1.0'), 'cc0')
  assert.equal(normaliseLicence('CC0'), 'cc0')
  assert.equal(normaliseLicence('Public Domain Mark 1.0'), 'public-domain')
  assert.equal(normaliseLicence('publicdomain'), 'public-domain')
  assert.equal(normaliseLicence('public-domain'), 'public-domain')
  assert.equal(normaliseLicence('MIT'), 'MIT')
})

test('a sound source is found in single, double, template and multi-line string literals', () => {
  const code = [
    "const a = { source: 'University of Iowa MIS, piano' }",
    `const b = { source: "Wikimedia Commons CC0, Scott Harding's Taiko" }`,
    'const c = { source: `University of Iowa MIS, ${recording}` }',
    'const d = {',
    '  source:',
    "    'Freesound CC0: Gretsch (bigjoedrummer), ' +",
    "    'Pearl MLX (stuntstudio)',",
    '}',
    'interface V { source?: string }',
    'let source: DataSource | null = null',
    'const e = { source: someVariable }',
  ].join('\n')
  assert.deepEqual(extractSoundSources(code), [
    'University of Iowa MIS, piano',
    "Wikimedia Commons CC0, Scott Harding's Taiko",
    'University of Iowa MIS, ${recording}',
    'Freesound CC0: Gretsch (bigjoedrummer), Pearl MLX (stuntstudio)',
  ])
  assert.deepEqual(checkSoundSource('University of Iowa MIS, piano', sources, 's'), [])
  assert.deepEqual(
    checkSoundSource('Jack Learman jSteelDrum v2, CC0 / Unlicense', sources, 's'),
    [],
  )
  assert.match(
    checkSoundSource('A friend recorded it (CC0)', sources, 's')[0],
    /not on the approved list/,
  )
})

test('a picture record without CC0-1.0, a generator or a local source fails', () => {
  const ok = {
    kind: 'illustration',
    method: 'native',
    generator: 'image_gen',
    author: 'Dot',
    license: 'CC0-1.0',
    source: 'src/a.png',
  }
  assert.deepEqual(checkPicture('a.webp', ok, sources), [])
  assert.deepEqual(checkPicture('a.webp', { ...ok, method: 'cutout' }, sources), [])
  assert.match(checkPicture('a.webp', { ...ok, license: 'CC-BY-4.0' }, sources)[0], /a\.webp/)
  assert.ok(checkPicture('a.webp', { ...ok, license: 'MIT' }, sources).length > 0)
  assert.ok(checkPicture('a.webp', { ...ok, generator: '' }, sources).length > 0)
  assert.ok(checkPicture('a.webp', { ...ok, author: undefined }, sources).length > 0)
  assert.ok(checkPicture('a.webp', { ...ok, method: 'stock-photo' }, sources).length > 0)
  assert.ok(
    checkPicture('a.webp', { ...ok, source: 'https://unsplash.com/photos/x' }, sources).length > 0,
  )
})

test('a classical piece without meta.source fails', () => {
  assert.match(checkPiece('classical-x', {}, sources)[0], /classical-x: .*no meta\.source/)
  // an original piece written by a model has no source, and needs none
  assert.deepEqual(checkPiece('caribbean-09', {}, sources), [])
  assert.equal(
    checkPiece('caribbean-09', { source: 'https://example.org/x', license: 'CC0-1.0' }, sources)
      .length,
    1,
  )
})

test('no music record cites the PDMX licence file that is not in the repository', () => {
  const dir = join(repoRoot, 'packages/music-library/classical')
  const records = readdirSync(dir).filter((name) => name.endsWith('.repairs.json'))
  assert.ok(records.length >= 232)
  let citing = 0
  for (const name of records) {
    const text = readFileSync(join(dir, name), 'utf8')
    assert.ok(!text.includes('PDMX-LICENCE'), name)
    if (text.includes('PDMX dataset/collection rights review: ')) {
      citing++
      assert.ok(text.includes('rights review: ASSET-MODIFICATIONS.md, PDMX rights review;'), name)
    }
  }
  assert.ok(citing >= 74, `${citing} records cite the review`)
})

test('the PDMX rights review states the facts the records rely on', () => {
  const text = readFileSync(join(repoRoot, 'ASSET-MODIFICATIONS.md'), 'utf8')
  const start = text.indexOf('### PDMX rights review')
  assert.ok(start >= 0)
  const end = text.indexOf('\n## ', start)
  const section = text.slice(start, end)
  for (const fact of [
    'https://github.com/pnlong/PDMX',
    'dataset of MuseScore',
    'CC BY 4.0',
    'individual scores whose own licence field is CC0',
    'score id',
    'licence',
    'compilation licence does not apply',
    'credited anyway',
    'in good faith',
    'is removed',
  ]) {
    assert.ok(section.includes(fact) || section.replace(/\s+/g, ' ').includes(fact), fact)
  }
})
