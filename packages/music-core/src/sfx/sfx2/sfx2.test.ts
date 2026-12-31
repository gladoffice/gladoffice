// SPDX-License-Identifier: Apache-2.0
// The later sounds (docs/spec/sound-effects.md, A library of over 1,000 sounds): one table test
// for all of them, a test a group, and the generated files against the groups' own rows.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { claudeNameProblem } from '../../../../../tools/author-names.mjs'
import { groupsOf, sfxListFiles } from '../../../scripts/sfx-list'
import { SFX_META } from '../meta'
import { SFX } from '../list'
import { checkSound } from '../sfx1/measure'
import { renderSfx1 } from '../sfx1/render'
import { SFX2_LOADERS } from './load'

/** low, so that a thousand sounds take seconds; the first 101 are measured at 44.1 kHz too */
const RATE = 22_050

describe('the later sounds', { timeout: 120_000 }, () => {
  it("the generated list is the groups' own rows", async () => {
    for (const [path, text] of await sfxListFiles())
      expect(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), path).toBe(text)
    expect(Object.keys(SFX_META).sort()).toEqual(SFX.map((sound) => sound.id).sort())
  })

  it('a group stays one when another file borrows from it, and no sound is left out', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ info: { id }, recipe: () => [] }))
    const files = new Map<string, Record<string, unknown>>([
      ['home', { home: [a] }],
      // a part of ui-games, whatever its own name
      ['games', { games: [b] }],
      ['ui-games', { uiGames: [b, c] }],
      ['ui-kit', { TAU: 6.28, STEEL: [1, 2], beep: () => 0 }],
    ])
    expect([...groupsOf(files)]).toEqual([
      ['home', [a]],
      ['ui-games', [b, c]],
    ])
    files.set('misnamed', { other: [{ info: { id: 'lost' }, recipe: () => [] }] })
    expect(() => groupsOf(files)).toThrow('misnamed: lost is in no group')
  })

  it('ids, labels and file names are unique across the library', () => {
    for (const field of ['id', 'label', 'file'] as const) {
      const seen = new Set<string>()
      const twice = SFX.map((sound) => sound[field].toLowerCase()).filter(
        (value) => seen.has(value) || !seen.add(value),
      )
      expect(twice, field).toEqual([])
    }
  })

  for (const [group, load] of Object.entries(SFX2_LOADERS))
    it(`every later sound keeps the library's rules: ${group}`, async () => {
      const faults: string[] = []
      for (const sound of await load()) {
        const { x, errors } = checkSound(sound, RATE)
        const again = renderSfx1(sound, RATE)
        if (!x.every((v, i) => v === again[i])) errors.push('another render differs')
        if (claudeNameProblem(sound.info.author)) errors.push(`author ${sound.info.author}`)
        faults.push(...errors.map((error) => `${sound.info.id}: ${error}`))
      }
      expect(faults).toEqual([])
    })
})
