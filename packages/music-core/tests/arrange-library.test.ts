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
  // after-graces (2026-12-12): the piccolo's trill endings in bars 897 and 901 now play
  'classical-beethoven-symphony-9-4':
    'f54a7174d2a948a7541ec2a079b6269ebfddbc3936d89879b16c9b9be85a0db7',
  'classical-beethoven-symphony-5-1':
    '22837c0f150139458f464242db698a36e9b6017c93d24713825f72cd8ba7221f',
  'classical-beethoven-symphony-6-1':
    'f8134696f15fed0bb2b0726169e6d3042f9e694b177b05b89de7d9d77160b47d',
  // after-graces (2026-12-12): the left hand's grace notes at the end of bars 180 and 631 now play
  'classical-chopin-scherzo-2': 'ce99940ce5f7e35c4a218ba07aa24ccfd61907db02f6a3cfd9353e1c98cad105',
  // nested repeats (2026-12-11): repeatPass is 1 again after a volta, and bar 53, the
  // second volta that starts the next repeat, now plays on its first time too
  'classical-smetana-comedians': '982c6036875391438567fcb4405f3d358c1be969be7bc3ce2dd7e5543d01b0c1',
  'classical-bizet-carmen-habanera':
    '7ebe30c764ab1d38200a1453109431fd3572b27bac8ab51c5e271ba271e27aa6',
}

/**
 * tracks and sections by id; infinities as text; `held` (the pedal's share of a note's
 * length, for the MIDI export) left out, so the hash still proves the performance unchanged
 */
const replacer = (key: string, value: unknown) =>
  key === 'held'
    ? undefined
    : key === 'track' || key === 'section'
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
