// SPDX-License-Identifier: Apache-2.0
// Translated names and descriptions (docs/spec/music-library.md, Translations).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { namesFiles, sourceHash } from '../scripts/names'
import { entryProblems } from '../scripts/translations'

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
})
