// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { arrange, parseMusicFile } from '../src'

/**
 * SHA-256 of `arrange()`'s JSON for library pieces, taken from the arranger before its
 * lookups were indexed (docs/spec/music.md, Arranger). Each piece leans on one lookup:
 * slurs, accents and words (9-4), paired tremolos (6-1), the pedal (Chopin), hairpins
 * and accent dynamics (Smetana), pizzicato (Bizet). When a piece itself changes, take
 * its new hash from the arranger as it was before any change to arrange.ts.
 */
const HASHES: Record<string, string> = {
  'classical-beethoven-symphony-9-4':
    'bb0be96e848a68e2dc98d8830a6a0cfdb9ed1433eb805e7497c788bef8116ba2',
  'classical-beethoven-symphony-5-1':
    '22837c0f150139458f464242db698a36e9b6017c93d24713825f72cd8ba7221f',
  'classical-beethoven-symphony-6-1':
    'f8134696f15fed0bb2b0726169e6d3042f9e694b177b05b89de7d9d77160b47d',
  'classical-chopin-scherzo-2': '15c244f6986b0c6f1b51b10925e9b3dc104a811ad20ba1312a2b592834c98565',
  'classical-smetana-comedians': '6911deb239da877264cb2d24a55662ce6ecc44baa5257c8f84b2926e5091f80f',
  'classical-bizet-carmen-habanera':
    'e76f3d5adf4167c5dae6a2aeb2833618f979ad41c3af8e7626578d02d81c7f08',
}

/** tracks and sections by id; infinities as text */
const replacer = (key: string, value: unknown) =>
  key === 'track' || key === 'section'
    ? (value as { id: string }).id
    : typeof value === 'number' && !Number.isFinite(value)
      ? String(value)
      : value

describe('music arrange library', () => {
  it('music arrange output of library pieces is unchanged', () => {
    for (const [id, hash] of Object.entries(HASHES)) {
      const doc = parseMusicFile(
        readFileSync(
          new URL(`../../music-library/library/pieces/${id}.gladmusic`, import.meta.url),
        ),
      )
      const json = JSON.stringify(arrange(doc), replacer)
      expect(createHash('sha256').update(json).digest('hex'), id).toBe(hash)
    }
  })
})
