// SPDX-License-Identifier: Apache-2.0
// Recipes load by group (docs/spec/sound-effects.md, A library of over 1,000 sounds, Loading).
import { expect, it, vi } from 'vitest'
import type { SfxId } from './ids'

const loads = vi.hoisted(() => vi.fn())
vi.mock('./groups', async (original) => {
  const { SFX_GROUPS } = await original<typeof import('./groups')>()
  return { SFX_GROUPS: { ...SFX_GROUPS, testing: ['test-beep'] } }
})
vi.mock('./sfx2/load', () => ({
  SFX2_LOADERS: {
    testing: async () => {
      loads()
      return [
        {
          info: { id: 'test-beep', seconds: 0.2, label: 'Beep' },
          recipe: (sr: number, _: unknown, seconds: number) =>
            Float64Array.from({ length: Math.round(sr * seconds) }, (_, i) =>
              Math.sin((i * 2 * Math.PI * 440) / sr),
            ),
        },
      ]
    },
  },
}))

const { loadSfx, renderSfx, sfxInfo, sfxSamples } = await import('./index')
const beep = 'test-beep' as SfxId

it('a sound whose group is not loaded is refused by name', async () => {
  // the first sounds are always there, and what is no sound is passed over
  await loadSfx(['coin', 'nonsense', undefined, 'data:audio/wav;base64,UklGRg=='])
  expect(loads).not.toHaveBeenCalled()
  expect(renderSfx('coin', 8000).length).toBe(sfxInfo('coin').seconds * 8000)
  expect(() => renderSfx(beep, 8000)).toThrow('"test-beep" is not loaded')
})

it('a sound of a group renders once its group is loaded', async () => {
  expect(await sfxSamples(beep, 8000)).toHaveLength(1600)
  await loadSfx([beep, 'coin'])
  expect(sfxInfo(beep).label).toBe('Beep')
  expect(loads).toHaveBeenCalledTimes(1)
})
