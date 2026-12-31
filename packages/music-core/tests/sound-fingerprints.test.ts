// SPDX-License-Identifier: Apache-2.0
// Frozen sounds (docs/spec/music/synthesizer.md): a released instrument or sound effect id
// keeps its sound, as documents made with it play it again.
import { describe, expect, it } from 'vitest'
import {
  FINGERPRINT_GROUPS,
  RULE,
  readBaseline,
  soundChanges,
  soundFingerprints,
} from '../tools/sound-fingerprint'

describe('frozen sounds', () => {
  const released = readBaseline()

  it.each(Object.keys(FINGERPRINT_GROUPS))(
    'instrument and sound-effect fingerprints match the released baseline: %s',
    async (group) => {
      const now = await soundFingerprints(group)
      const unreleased = Object.keys(now).filter((id) => !(id in released))
      const known = Object.keys(now).filter((id) => id in released)
      const changed = soundChanges(Object.fromEntries(known.map((id) => [id, released[id]!])), now)
      expect(changed, `${changed.join('\n')}\n${RULE}`).toEqual([])
      expect(
        unreleased,
        'new ids: run `bun packages/music-core/tools/sound-fingerprint.ts --update`',
      ).toEqual([])
    },
    60_000,
  )

  it('no released instrument or sound effect is gone', () => {
    const ids = new Set(Object.values(FINGERPRINT_GROUPS).flat())
    expect(Object.keys(released).filter((id) => !ids.has(id))).toEqual([])
  })

  it('a changed sound fails with the rule', () => {
    const piano = released['instrument:piano']!
    const louder = { ...piano, rms: piano.rms.map((v) => v + 3) }
    expect(soundChanges(released, { ...released, 'instrument:piano': louder })).toEqual([
      expect.stringMatching(/^instrument:piano: level 1\/8/),
    ])
    const { ['sfx:pop']: _gone, ...rest } = released
    expect(soundChanges(released, rest)).toEqual(['sfx:pop: gone'])
    expect(RULE).toMatch(/new id or a version suffix/)
  })
})
