// SPDX-License-Identifier: Apache-2.0
// The cross-checked bulk import (docs/spec/music-library.md, Cross-checked bulk import).
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { importMusicXml, mxlFile, parseMusicFile, serializeText } from '@gladoffice/music-core'
import { crossCheck } from '../scripts/cross-check'
import {
  importBulk,
  titledMinorKey,
  type BulkEncoding,
  type BulkJob,
} from '../scripts/classical-bulk'
import { linkedStavesAsOne, restoreNames, sameNotes } from '../scripts/classical-scores'

const PACKAGE = join(import.meta.dirname, '..')

/** A score of the given parts, each a list of bars of `<note>` bodies (divisions 1, 4/4). */
const score = (parts: string[][], extra = '') =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list>${parts
    .map((_, i) => `<score-part id="P${i + 1}"><part-name>Part ${i + 1}</part-name></score-part>`)
    .join('')}</part-list>${parts
    .map(
      (bars, i) =>
        `<part id="P${i + 1}">${bars
          .map(
            (body, b) =>
              `<measure number="${b + 1}">${b === 0 ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${extra}` : ''}${body}</measure>`,
          )
          .join('')}</part>`,
    )
    .join('')}</score-partwise>`
const n = (step: string, beats = 1, octave = 4, mark = '') =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${beats}</duration><type>${beats === 4 ? 'whole' : beats === 2 ? 'half' : 'quarter'}</type>${mark}</note>`
const doc = async (xml: string) => (await importMusicXml(xml)).doc

const melody = [n('C') + n('D') + n('E') + n('F'), n('G', 2) + n('E', 2), n('C', 4)]
const bass = [n('C', 4, 3), n('G', 4, 2), n('C', 4, 3)]

describe('cross-checked bulk import', () => {
  it('cross-check agrees on the same notes however the parts, marks and repeats are written', async () => {
    const two = await doc(score([melody, bass]))
    // one staff with both voices, a staccato and an accent, the same notes
    const one = await doc(
      score([
        [
          n('C', 1, 4, '<notations><articulations><staccato/></articulations></notations>') +
            n('D') +
            n('E') +
            n('F') +
            '<backup><duration>4</duration></backup>' +
            n('C', 4, 3).replace('</note>', '<voice>2</voice></note>'),
          n('G', 2, 4, '<notations><articulations><accent/></articulations></notations>') +
            n('E', 2) +
            '<backup><duration>4</duration></backup>' +
            n('G', 4, 2).replace('</note>', '<voice>2</voice></note>'),
          n('C', 4) +
            '<backup><duration>4</duration></backup>' +
            n('C', 4, 3).replace('</note>', '<voice>2</voice></note>'),
        ],
      ]),
    )
    expect(crossCheck(two, one)).toMatchObject({ agree: true, bars: [], shared: 1 })
    // a repeat sign against the passage written out twice
    const repeated = await doc(
      score([
        [
          '<barline location="left"><repeat direction="forward"/></barline>' + melody[0]!,
          melody[1]! + '<barline location="right"><repeat direction="backward"/></barline>',
        ],
      ]),
    )
    const written = await doc(score([[melody[0]!, melody[1]!, melody[0]!, melody[1]!]]))
    expect(crossCheck(repeated, written).agree).toBe(true)
  })

  it('cross-check lists the bars where two encodings differ', async () => {
    const a = await doc(score([melody]))
    const b = await doc(score([[melody[0]!, n('G', 2) + n('F', 2), melody[2]!]]))
    const check = crossCheck(a, b)
    expect(check.agree).toBe(false)
    expect(check.bars).toEqual([2])
    expect(check.shared).toBeCloseTo(6 / 7)
  })

  it('bulk import takes a piece only when its primary agrees with a second encoding and passes the gate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bulk-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const file = (name: string, xml: string) => {
      writeFileSync(join(dir, name), xml)
      return join(dir, name)
    }
    const encoding = (name: string, xml: string): BulkEncoding => ({
      file: file(name, xml),
      corpus: 'pdmx',
      url: `https://musescore.com/score/${name}`,
      license: 'CC0',
      edition: `PDMX v9 / MuseScore ${name}`,
    })
    const job = (id: string, primary: BulkEncoding, checks: BulkEncoding[]): BulkJob => ({
      id,
      name: id,
      popularity: 10,
      verification: 'cross-checked',
      work: 'Study',
      composer: 'Johann Sebastian Bach',
      composerDied: 1750,
      published: 1850,
      publication: 'dated 1850',
      description: 'A study.',
      sourceNote: 'A study.',
      style: 'baroque',
      primary,
      checks,
    })
    const root = join(dir, 'pkg')
    const result = await importBulk(
      [
        job('classical-a', encoding('1', score([melody])), [encoding('2', score([melody]))]),
        job('classical-b', encoding('3', score([melody])), [
          encoding('4', score([[melody[0]!, n('G', 2) + n('F', 2), melody[2]!]])),
        ]),
        job(
          'classical-c',
          encoding(
            '5',
            score(
              [melody],
              '<figured-bass><figure><figure-number>6</figure-number></figure></figured-bass>',
            ),
          ),
          [encoding('6', score([melody]))],
        ),
        job(
          'classical-d',
          encoding(
            '7',
            score([
              [
                melody[0]!,
                n(
                  'G',
                  1,
                  4,
                  '<notations><articulations><detached-legato/></articulations></notations>',
                ) +
                  n('G') +
                  n('E', 2),
                melody[2]!,
              ],
            ]),
          ),
          [encoding('8', score([[melody[0]!, n('G') + n('G') + n('E', 2), melody[2]!]]))],
        ),
      ],
      join(dir, 'source'),
      root,
      '2026-12-11',
    )
    expect(result.taken).toEqual(['classical-a', 'classical-c'])
    expect(result.held.map((h) => h.id)).toEqual(['classical-b', 'classical-d'])
    expect(result.held[0]!.why).toMatch(/bars 2/)
    expect(result.held[1]!.why).toMatch(/unexplained: detached-legato/)
    expect(readdirSync(join(root, 'classical')).sort()).toEqual([
      'classical-a.json',
      'classical-a.repairs.json',
      'classical-c.json',
      'classical-c.repairs.json',
    ])
    const meta = JSON.parse(readFileSync(join(root, 'classical', 'classical-a.json'), 'utf8'))
    expect(meta).toMatchObject({ verification: 'cross-checked', from: 'bulk1/a.gladmusic' })
    const recordText = readFileSync(join(root, 'classical', 'classical-a.repairs.json'), 'utf8')
    expect(recordText).not.toContain(dir)
    const record = JSON.parse(recordText)
    expect(record.source).toEqual({
      corpus: 'pdmx',
      url: 'https://musescore.com/score/1',
      license: 'CC0',
      edition: 'PDMX v9 / MuseScore 1',
    })
    expect(record.checks.length).toBeGreaterThan(0)
    for (const check of record.checks) expect(check).not.toHaveProperty('file')
  })

  it('the residue rules R2, R3 and R5 release a held row; a row that also needs R1 or R4 stays held', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bulk-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const wedge = (type: string, niente = '') =>
      `<direction><direction-type><wedge type="${type}"${niente}/></direction-type></direction>`
    const niente = wedge('crescendo', ' niente="yes"') + n('C') + n('D') + wedge('stop')
    const harmonic = '<notations><technical><harmonic><natural/></harmonic></technical></notations>'
    const placeholder =
      '<backup><duration>2</duration></backup><note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>2</voice><type>half</type><notehead>none</notehead></note>'
    const rows: Record<string, string[]> = {
      r2: [niente + n('E') + n('F'), melody[1]!, melody[2]!],
      r3: [
        melody[0]!,
        n('G', 2, 4, '<notations><articulations><soft-accent/></articulations></notations>') +
          n('E', 2),
        melody[2]!,
      ],
      r5: [melody[0]!, melody[1]!, wedge('diminuendo') + n('C', 4)],
      r1: [melody[0]!, n('G', 2) + n('E', 2) + placeholder, melody[2]!],
      r4: [melody[0]!, melody[1]!, n('C', 4, 4, harmonic)],
      'r2-r4': [niente + n('E') + n('F'), melody[1]!, n('C', 4, 4, harmonic)],
    }
    const jobs = Object.entries(rows).map(([id, bars]): BulkJob => {
      writeFileSync(join(dir, `${id}.xml`), score([bars]))
      return {
        id: `classical-${id}`,
        name: id,
        popularity: 10,
        verification: 'curated',
        work: 'Song',
        composer: 'Franz Schubert',
        composerDied: 1828,
        publication: 'dated 1828',
        description: 'A song.',
        sourceNote: 'A song.',
        style: 'romantic',
        primary: {
          file: join(dir, `${id}.xml`),
          corpus: 'openscore-lieder',
          url: `https://github.com/OpenScore/Lieder/${id}`,
          license: 'CC0',
          edition: `OpenScore Lieder ${id}`,
        },
        checks: [],
      }
    })
    const result = await importBulk(jobs, join(dir, 'source'), join(dir, 'pkg'), '2026-12-18')
    expect(result.taken).toEqual(['classical-r2', 'classical-r3', 'classical-r5'])
    expect(Object.fromEntries(result.held.map((h) => [h.id, h.why]))).toEqual({
      'classical-r1': expect.stringMatching(/^unexplained: placeholder note without a notehead/),
      'classical-r4': 'unexplained: harmonic',
      'classical-r2-r4': 'unexplained: harmonic',
    })
  })

  it('no repair record names a file on the importing machine', () => {
    for (const name of readdirSync(join(PACKAGE, 'classical'))) {
      if (!name.endsWith('.repairs.json')) continue
      const text = readFileSync(join(PACKAGE, 'classical', name), 'utf8')
      expect(text, name).not.toMatch(/"file": "(?:\/|[A-Z]:)|\/home\/|\/Users\//)
    }
  })

  it('a title in the minor key of a signature without its mode names the key when the bass ends on its tonic', async () => {
    const inA = [n('A', 4, 2), n('E', 4, 2), n('A', 4, 2)]
    const aMinor = await doc(score([melody, inA]))
    expect(titledMinorKey('Prelude in A minor', aMinor)).toBe('A minor')
    expect(titledMinorKey('Prelude in A-flat minor', aMinor)).toBeNull()
    expect(titledMinorKey('Prelude in D minor', aMinor)).toBeNull()
    expect(titledMinorKey('Prelude', aMinor)).toBeNull()
    // the relative major's piece, or a movement of a minor work that ends in it, keeps its key
    expect(titledMinorKey('Prelude in A minor', await doc(score([melody, bass])))).toBeNull()
    const fSharp = n('F', 4, 2).replace('</step>', '</step><alter>1</alter>')
    const sharps = await doc(
      score([melody, [fSharp, fSharp, fSharp]]).replaceAll('<fifths>0', '<fifths>3'),
    )
    expect(titledMinorKey('Prelude in F-sharp minor', sharps)).toBe('F# minor')
  })

  it('a score file matches its piece whatever MusicXML elements or note names either keeps', async () => {
    const plain = await doc(score([melody, bass]))
    const kept = structuredClone(plain)
    const first = Object.values(kept.sections[0]!.bars[0]!.notes)[0]![0]!
    first.extra = [{ xml: '<notehead>diamond</notehead>' }]
    first.spelled = ['Fb4']
    expect(sameNotes(plain, kept)).toBe(true)
    first.pitch = first.pitch! + 1
    expect(sameNotes(plain, kept)).toBe(false)
  })

  it('a guitar kept as two tracks of the same notes is one with its TAB staff, two parts are not', async () => {
    const guitar = await doc(score([melody]))
    guitar.tracks[0]!.tab = { strings: [64, 59, 55, 50, 45, 40] }
    const [first] = Object.values(guitar.sections[0]!.bars[0]!.notes)[0]!
    first!.strings = [2]
    first!.dyn = 'mf'
    const older = await doc(score([melody, melody]))
    const copy = older.tracks[1]!.id
    older.sections[0]!.bars[0]!.notes[copy]![0]!.dyn = 'mf'
    expect(sameNotes(guitar, linkedStavesAsOne(older, guitar))).toBe(true)
    const duet = await doc(score([melody, bass]))
    expect(linkedStavesAsOne(duet, guitar)).toBe(duet)
    delete guitar.tracks[0]!.tab
    expect(linkedStavesAsOne(older, guitar)).toBe(older)
  })

  it('a score file matches its piece whatever its tracks are called, but not with its tracks in another order', async () => {
    const plain = await doc(score([melody, bass]))
    const renamed = structuredClone(plain)
    const ids = new Map(renamed.tracks.map((t, i) => [t.id, `midi-${i + 2}-${i + 1}`]))
    for (const t of renamed.tracks) t.id = ids.get(t.id)!
    for (const bar of renamed.sections.flatMap((s) => s.bars))
      bar.notes = Object.fromEntries(
        Object.entries(bar.notes)
          .reverse()
          .map(([track, events]) => [ids.get(track)!, events]),
      )
    expect(sameNotes(plain, renamed)).toBe(true)
    const otherKind = structuredClone(renamed)
    otherKind.tracks[1]!.kind = 'auto'
    expect(sameNotes(plain, otherKind)).toBe(false)
    const swapped = structuredClone(renamed)
    swapped.tracks.reverse()
    expect(sameNotes(plain, swapped)).toBe(false)
    const fewer = structuredClone(renamed)
    fewer.tracks.pop()
    expect(sameNotes(plain, fewer)).toBe(false)
  })

  it('restores written note names only when the whole piece pairs', async () => {
    const dir = mkdtempSync(join(PACKAGE, 'names-'))
    onTestFinished(() => rmSync(dir, { recursive: true }))
    const file = join(dir, 'piece.gladmusic')
    const piece = await doc(score([[n('E', 2) + n('G', 2)]]))
    piece.meta.title = 'Library title'
    const before = serializeText(piece)
    writeFileSync(file, before)
    const flat = n('F', 2).replace('</step>', '</step><alter>-1</alter>')
    const pack = (last: string) => mxlFile(score([[flat + n(last, 2)]]))
    expect(await restoreNames(file, pack('A'), true)).toEqual({ notes: 2, changed: 0, unpaired: 1 })
    expect(readFileSync(file, 'utf8')).toBe(before)
    const match = pack('G')
    expect(await restoreNames(file, match, false)).toEqual({ notes: 2, changed: 1, unpaired: 0 })
    expect(readFileSync(file, 'utf8')).toBe(before)
    await restoreNames(file, match, true)
    expect(readFileSync(file, 'utf8')).toBe(before.replace('E4/', 'Fb4/'))
  })

  it('every classical score file imports to the notes of its library piece', async () => {
    const scores = join(PACKAGE, 'library', 'scores')
    const index = JSON.parse(readFileSync(join(PACKAGE, 'classical', 'scores.json'), 'utf8'))
    // every bulk piece has one (it is made from it)
    for (const file of readdirSync(join(PACKAGE, 'classical'))) {
      if (!file.endsWith('.json') || file.endsWith('.repairs.json') || file === 'scores.json')
        continue
      const meta = JSON.parse(readFileSync(join(PACKAGE, 'classical', file), 'utf8'))
      if (/^bulk\d/.test(meta.from)) expect(index.scores[meta.id], meta.id).toBeDefined()
    }
    // the pack build imports every file before it is listed (classical-scores.ts, classical-bulk.ts);
    // here every file must be the listed bytes, and every tenth is imported again: all 1,926
    // take longer than the test may run
    const ids = Object.keys(index.scores).sort()
    for (const [n, id] of ids.entries()) {
      let pack: Uint8Array
      try {
        pack = new Uint8Array(readFileSync(join(scores, `${id}.mxl`)))
      } catch {
        continue // the packed scores are not fetched in this checkout
      }
      expect(createHash('sha256').update(pack).digest('hex'), id).toBe(index.scores[id].sha256)
      if (n % 10) continue
      const piece = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${id}.gladmusic`)),
      )
      const { doc } = await importMusicXml(pack)
      expect(sameNotes(doc, linkedStavesAsOne(piece, doc)), id).toBe(true)
    }
  }, 900_000)
})
