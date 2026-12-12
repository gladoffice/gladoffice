// SPDX-License-Identifier: Apache-2.0
// Translated names and descriptions (docs/spec/music-library.md, Translations).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { nameHash, namesFiles, sourceHash } from '../scripts/names'
import { entryProblems } from '../scripts/translations'
import { AWAITING_TRANSLATORS } from './awaiting-translators'
import { servedCatalog, servedNames, servedSearch } from './served'

let root: string | undefined
afterEach(() => root && rmSync(root, { recursive: true, force: true }))

describe('translations', () => {
  it('a translation is served only for the English it was made from, and zh-TW is generated', () => {
    root = mkdtempSync(join(tmpdir(), 'music-library-'))
    mkdirSync(join(root, 'translations'))
    writeFileSync(
      join(root, 'translations', 'zh.json'),
      JSON.stringify({
        license: 'Apache-2.0',
        pieces: {
          a: {
            name: '铜色庭院',
            description: '温暖的乐曲。',
            source: sourceHash('Copper Court', 'Warm.'),
          },
          b: { name: '旧名字', description: '旧说明。', source: sourceHash('Old Name', 'Old.') },
        },
      }),
    )
    const english = new Map([
      ['a', { name: 'Copper Court', description: 'Warm.' }],
      ['b', { name: 'New Name Reprise', description: 'Old.' }],
    ])
    const files = namesFiles(english, root)
    expect([...files.keys()]).toEqual(['zh', 'zh-TW'])
    expect(files.get('zh')!.pieces).toEqual({ a: ['铜色庭院', '温暖的乐曲。'] })
    expect(files.get('zh-TW')!.pieces).toEqual({ a: ['銅色庭院', '溫暖的樂曲。'] })
  })

  it('a translated name is still served when only its description changed', () => {
    root = mkdtempSync(join(tmpdir(), 'music-library-'))
    mkdirSync(join(root, 'translations'))
    const stale = (name: string) => ({
      name: '小赋格',
      description: '旧说明。',
      source: sourceHash(name, 'From PDMX.'),
      nameSource: nameHash(name),
    })
    writeFileSync(
      join(root, 'translations', 'zh.json'),
      JSON.stringify({
        license: 'Apache-2.0',
        pieces: { a: stale('Little Fugue'), b: stale('Old') },
      }),
    )
    const english = new Map([
      ['a', { name: 'Little Fugue', description: 'A fugue for organ.' }],
      ['b', { name: 'Renamed', description: 'A fugue for organ.' }],
    ])
    expect(namesFiles(english, root).get('zh')!.pieces).toEqual({
      a: ['小赋格', 'A fugue for organ.'],
    })
  })

  it('a finished batch entry is checked before it is applied', () => {
    const source = { name: 'Paper Boats', description: 'Gentle plucks.' }
    const entry = (name: string, description = 'Des plis doux.') => ({
      id: 'x',
      source,
      context: { style: 'Lo-fi', moods: [] },
      name,
      description,
    })
    expect(entryProblems(entry('Bateaux de papier'), 'fr')).toEqual([])
    expect(entryProblems(entry('', ''), 'fr')).toEqual(['empty name', 'empty description'])
    expect(entryProblems(entry('Paper Boats'), 'fr')).toEqual(['name left in English'])
    expect(entryProblems(entry('«Bateaux»'), 'fr')).toEqual(['quotes around the name'])
    expect(entryProblems(entry('纸船'.repeat(13)), 'zh')).toEqual(['name too long'])
  })

  it('a classical piece with no English description is translated with its name alone', () => {
    const entry = (name: string, description = '') => ({
      id: 'classical-bach-bourree-bwv996',
      source: { name: 'Bourrée — Lute Suite, BWV 996', description: '' },
      context: { style: 'Baroque', moods: [] },
      name,
      description,
    })
    expect(entryProblems(entry('Bourrée — Suite pour luth, BWV 996'), 'fr')).toEqual([])
    expect(entryProblems(entry(''), 'fr')).toEqual(['empty name'])
    root = mkdtempSync(join(tmpdir(), 'music-library-'))
    mkdirSync(join(root, 'translations'))
    writeFileSync(
      join(root, 'translations', 'fr.json'),
      JSON.stringify({
        license: 'Apache-2.0',
        pieces: {
          a: { name: 'Bourrée', description: '', source: sourceHash('Bourrée — Lute', '') },
        },
      }),
    )
    const english = new Map([['a', { name: 'Bourrée — Lute', description: '' }]])
    expect(namesFiles(english, root).get('fr')!.pieces).toEqual({ a: ['Bourrée', ''] })
  })

  it('classical translations accept established original titles with movement and catalogue information', () => {
    const name = 'Clair de lune — Suite bergamasque, III'
    const entry = {
      id: 'classical-debussy-clair-de-lune',
      source: { name, description: 'Piano.' },
      context: { style: 'Early 20th century', moods: [] },
      name,
      description: 'A translated description.',
    }
    expect(entryProblems(entry, 'fr')).toEqual([])
    expect(entryProblems(entry, 'ja')).toEqual([])
    expect(entryProblems({ ...entry, name: '', description: '' }, 'fr')).toEqual([
      'empty name',
      'empty description',
    ])
    expect(entryProblems({ ...entry, name: '「Clair de lune」' }, 'ja')).toEqual([
      'quotes around the name',
    ])
    expect(
      entryProblems({ ...entry, name: '「Clair de lune」 — Suite bergamasque, III' }, 'ja'),
    ).toEqual([])
  })

  it('every classical piece has current names and descriptions in all six served languages', () => {
    const catalog = servedCatalog()
    const { descriptions } = servedSearch()
    const awaiting: readonly string[] = AWAITING_TRANSLATORS.pieces
    const all = catalog.pieces.filter(
      (piece: { collection?: string }) => piece.collection === 'classical',
    ) as { id: string; name: string }[]
    // every piece after the last translation batch is a bulk import awaiting the translators
    expect(all).toHaveLength(1636 + awaiting.length)
    for (const id of awaiting) expect(all.map((piece) => piece.id)).toContain(id)
    const classical = all.filter((piece) => !awaiting.includes(piece.id))
    const english = new Map(
      classical.map((piece) => [
        piece.id,
        { name: piece.name, description: descriptions[piece.id]! },
      ]),
    )
    const current = namesFiles(english)
    for (const lang of ['zh', 'zh-TW', 'fr', 'es', 'ja', 'ko']) {
      const names = current.get(lang)!.pieces
      const served = servedNames(lang)
      expect(Object.keys(names), lang).toHaveLength(classical.length)
      for (const id of awaiting) expect(served.pieces[id], `${lang}: ${id}`).toBeUndefined()
      for (const { id } of classical) {
        expect(names[id]![0].trim(), `${lang}: ${id} name`).not.toBe('')
        // a piece with a name only has no English description to translate
        expect(names[id]![1].trim() === '', `${lang}: ${id} description`).toBe(
          english.get(id)!.description === '',
        )
        expect(served.pieces[id], `${lang}: ${id}`).toEqual(names[id])
      }
    }
  })
})
