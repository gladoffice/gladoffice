// SPDX-License-Identifier: Apache-2.0
// The platformer panel's SVG library follows the interface language (second review of
// names first, docs/spec/libraries.md, 10).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ lang: 'en' }))
const loadSvgAssets = vi.hoisted(() =>
  vi.fn(async (lang: string) => [
    {
      id: 'scenery-pf-candle',
      name: lang === 'fr' ? 'Feu follet de bougie' : 'Candle wisp',
      style: 'pixel',
      library: true,
      ...(lang === 'fr' ? { english: 'Candle wisp' } : {}),
    },
  ]),
)
vi.mock('../../../i18n/locale.svelte', () => ({
  locale: {
    get current() {
      return state.lang
    },
  },
}))
vi.mock('../../../host/capabilities', () => ({
  svgSamples: async () => ({
    loadSvgAssets,
    searchSvgAssets: (assets: unknown[]) => assets,
    prepareSvgNames: async () => {},
  }),
}))
vi.mock('@gladoffice/platform/search-lexicon', () => ({ queryPositions: async () => undefined }))

const { libraryAssets, searchPieces } = await import('./library')

describe('the fly-through SVG library', () => {
  beforeEach(() => {
    state.lang = 'en'
    loadSvgAssets.mockClear()
  })

  it('names its assets in the language the interface has now', async () => {
    expect((await libraryAssets())[0]!.name).toBe('Candle wisp')
    state.lang = 'fr'
    expect((await searchPieces('Feu follet de bougie', 'pixel'))[0]!.name).toBe(
      'Feu follet de bougie',
    )
    // once per language
    await libraryAssets()
    expect(loadSvgAssets.mock.calls.map(([lang]) => lang)).toEqual(['en', 'fr'])
  })
})
