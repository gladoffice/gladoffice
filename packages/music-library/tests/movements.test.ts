// SPDX-License-Identifier: Apache-2.0
// Movements and song texts in the bulk import (docs/spec/music-library.md, Movements; Song texts).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { importMusicXml, musicXmlText, parseMusicFile } from '@gladoffice/music-core'
import { importBulk, type BulkJob } from '../scripts/classical-bulk'
import { cutMeasures, movementRanges } from '../scripts/movements'

const note = (step: string, lyric = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>${lyric}</note>`
const final = '<barline location="right"><bar-style>light-heavy</bar-style></barline>'
const attributes = (fifths: number, beats: number) =>
  `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
const tempo = (bpm: number, words: string) =>
  `<direction placement="above"><direction-type><words>${words}</words></direction-type><sound tempo="${bpm}"/></direction>`

/**
 * A two-movement quartet-like work in one part: I in G (bars 1-3, a minuet's Fine with a final
 * barline at bar 2 that is no movement end), II numbered from 1 again (bars 4-5, same key).
 */
const work = (bars: { number: string; body: string }[]) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Violin I</part-name></score-part></part-list><part id="P1">${bars
    .map((b) => `<measure number="${b.number}">${b.body}</measure>`)
    .join('')}</part></score-partwise>`
const twoMovements = work([
  { number: '1', body: attributes(1, 4) + tempo(120, 'I. Allegro') + note('G') },
  { number: '2', body: note('A') + final },
  { number: '3', body: note('B') + final },
  { number: '1', body: tempo(60, 'II. Adagio') + note('D') },
  { number: '2', body: note('E') + final },
])

const songJob = (file: string, id: string, extra: Partial<BulkJob>): BulkJob => ({
  id,
  name: id,
  popularity: 10,
  verification: 'curated',
  work: 'Song',
  composer: 'Franz Schubert',
  composerDied: 1828,
  publication: 'composer died 1828',
  description: 'A song.',
  style: 'romantic',
  primary: {
    file,
    corpus: 'openscore-lieder',
    url: 'https://github.com/OpenScore/Lieder',
    license: 'CC0',
    edition: 'OpenScore Lieder',
  },
  checks: [],
  ...extra,
})

describe('movements', () => {
  it('a whole-work file is cut into its movements where a final barline is followed by a new numbering or a movement number', () => {
    expect(movementRanges(twoMovements)).toEqual([
      { from: 1, to: 3 },
      { from: 4, to: 5 },
    ])
    // a movement number after a final barline starts a movement even when the numbering runs on
    const runOn = work([
      { number: '1', body: attributes(0, 4) + note('C') + final },
      { number: '2', body: tempo(90, 'III') + note('D') },
    ])
    expect(movementRanges(runOn)).toEqual([
      { from: 1, to: 1 },
      { from: 2, to: 2 },
    ])
  })

  it('a cut movement keeps the key, time, clef and tempo in force before it', async () => {
    const second = cutMeasures(
      work([
        { number: '1', body: attributes(1, 3) + tempo(120, 'I.') + note('G') + final },
        { number: '1', body: note('D') + final },
      ]),
      2,
      2,
    )
    expect(second).toContain('<fifths>1</fifths>')
    expect(second).toContain('<beats>3</beats>')
    expect(second).toContain('<sign>G</sign>')
    expect(second).toContain('<sound tempo="120"/>')
    const { doc } = await importMusicXml(second)
    expect(doc.sections.flatMap((s) => s.bars)).toHaveLength(1)
    expect(doc.global.key).toBe('G major')
    // the movement's own tempo wins over the one before it
    const own = cutMeasures(twoMovements, 4, 5)
    expect(own).not.toContain('<sound tempo="120"/>')
    expect(own).toContain('<sound tempo="60"/>')
  })

  it('bulk import takes one movement of a whole-work file and leaves out the words when asked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'movements-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const sung = work([
      {
        number: '1',
        body:
          attributes(0, 4) +
          note('C', '<lyric number="1"><syllabic>single</syllabic><text>Herz</text></lyric>'),
      },
      { number: '2', body: note('D') + final },
      { number: '1', body: tempo(60, 'II.') + note('E') + final },
    ]).replace('<part-list>', '<defaults><lyric-font font-size="10"/></defaults><part-list>')
    writeFileSync(join(dir, 'work.musicxml'), sung)
    const job = (id: string, extra: Partial<BulkJob>) =>
      songJob(join(dir, 'work.musicxml'), id, extra)
    const root = join(dir, 'pkg')
    const result = await importBulk(
      [
        job('classical-x-1', { cut: { from: 1, to: 2 } }),
        job('classical-x-2', { cut: { from: 3, to: 3 }, withoutWords: 'poet unverified' }),
        job('classical-x-words', { withoutWords: 'poet died after 1955' }),
      ],
      join(dir, 'source'),
      root,
      '2026-12-11',
      'bulk9',
    )
    expect(result.held).toEqual([])
    const pack = async (id: string) =>
      musicXmlText(new Uint8Array(readFileSync(join(root, 'library', 'scores', `${id}.mxl`))))
    const first = await importMusicXml(await pack('classical-x-1'))
    expect(first.doc.sections.flatMap((s) => s.bars)).toHaveLength(2)
    expect(await pack('classical-x-1')).toContain('Herz')
    expect(await pack('classical-x-2')).toContain('bars 3-3 of the whole work')
    const words = await pack('classical-x-words')
    expect(words).not.toMatch(/<lyric[\s>]/)
    expect(words).toContain('<lyric-font')
    expect(words).toContain('the sung words left out (poet died after 1955)')
    const record = JSON.parse(
      readFileSync(join(root, 'classical', 'classical-x-words.repairs.json'), 'utf8'),
    )
    expect(record.withoutWords).toBe('poet died after 1955')
  })
  it('bulk import keeps a sung part on the choir when it leaves out the words', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sung-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    // a source's voice part on a clarinet's program: the importer plays it as a voice by its name and words
    const song = work([
      {
        number: '1',
        body:
          attributes(0, 4) +
          note('C', '<lyric number="1"><syllabic>single</syllabic><text>Herz</text></lyric>') +
          final,
      },
    ]).replace(
      '<part-name>Violin I</part-name>',
      '<part-name>Singstimme</part-name><score-instrument id="P1-I1"><instrument-name>Clarinet in B♭</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-program>72</midi-program></midi-instrument>',
    )
    writeFileSync(join(dir, 'song.musicxml'), song)
    const root = join(dir, 'pkg')
    const result = await importBulk(
      [songJob(join(dir, 'song.musicxml'), 'classical-x-sung', { withoutWords: 'no poet named' })],
      join(dir, 'source'),
      root,
      '2026-12-18',
      'bulk11',
    )
    expect(result.held).toEqual([])
    const pack = await musicXmlText(
      new Uint8Array(readFileSync(join(root, 'library', 'scores', 'classical-x-sung.mxl'))),
    )
    expect(pack).not.toMatch(/<lyric[\s>]/)
    expect(pack).toContain('<instrument-sound>voice.vocals</instrument-sound>')
    expect(pack).toContain('part P1 marked as a voice')
    expect((await importMusicXml(pack)).doc.tracks[0]!.instrument.preset).toBe('choir')
    const piece = parseMusicFile(
      readFileSync(join(dir, 'source', 'bulk11', 'x-sung.gladmusic'), 'utf8'),
    )
    expect(piece.tracks[0]!.instrument.preset).toBe('choir')
  })
})
