// SPDX-License-Identifier: Apache-2.0
// Frozen sounds (docs/spec/music/synthesizer.md): a released instrument or sound effect id
// keeps its sound, as documents made with it play it again.
import { describe, expect, it } from 'vitest'
import { RULE, readBaseline, soundChanges, soundFingerprints } from '../tools/sound-fingerprint'

describe('frozen sounds', () => {
  it('instrument and sound-effect fingerprints match the released baseline', async () => {
    const released = readBaseline()
    const now = await soundFingerprints()
    const changed = soundChanges(released, now)
    expect(changed, `${changed.join('\n')}\n${RULE}`).toEqual([])
    const unreleased = Object.keys(now).filter((id) => !(id in released))
    expect(
      unreleased,
      'new ids: run `bun packages/music-core/tools/sound-fingerprint.ts --update`',
    ).toEqual([])
  }, 60_000)

  it('a changed sound fails with the rule', () => {
    const released = readBaseline()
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
