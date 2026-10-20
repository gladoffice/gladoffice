// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { browse } from '../src/picker'
import { packBrowse } from '../src/picker/pack'
import { browseData } from '../tools/picker/data'

const p = browse(packBrowse(browseData('en')))
const card = (id: string) => p.listStyles().find((s) => s.id === id)!

describe('picker', () => {
  it('lists styles, the tree and the facets', () => {
    expect(p.listStyles().length).toBeGreaterThan(1000)
    expect(card('ukiyo-e').pictures).toContain('ukiyo-e--still')
    expect(p.categoryTree().length).toBe(13)
    expect(p.facetDefs().axes.map((a) => a.id)).toHaveLength(8)
  })

  it('recommends 12–24 styles for a document kind, stable', () => {
    const deck = p.recommend({ docKind: 'deck', n: 18 })
    expect(deck).toHaveLength(18)
    expect(
      deck.every((id) =>
        card(id).facets.uses.some((u) =>
          ['business', 'education', 'technology', 'nonprofit-public'].includes(u),
        ),
      ),
    ).toBe(true)
    expect(p.recommend({ docKind: 'deck', n: 18 })).toEqual(deck)
    expect(p.recommend({ docKind: 'site', n: 3 })).toHaveLength(12)
    expect(p.recommend({ docKind: 'design', n: 99 })).toHaveLength(24)
    const near = p.recommend({ docKind: 'design', current: { id: 'ukiyo-e' }, n: 12 })
    expect(near).not.toContain('ukiyo-e')
    const kids = p.recommend({ docKind: 'design', use: 'children', n: 12 })
    expect(kids.every((id) => card(id).facets.uses.includes('children'))).toBe(true)
  })

  it('finds similar styles in the same category first', () => {
    const like = p.similar('ukiyo-e', 6)
    expect(like).toHaveLength(6)
    expect(like).not.toContain('ukiyo-e')
    expect(card(like[0]!).category).toBe(card('ukiyo-e').category)
  })

  it('orders options: the current one, the style own colour, then by fit', () => {
    const fonts = p.optionsFor('fonts', { id: 'ukiyo-e', items: { fonts: 'sora-figtree' } })
    expect(fonts[0]).toBe('sora-figtree')
    expect(new Set(fonts).size).toBe(fonts.length)
    const colours = p.optionsFor('colour', { id: 'ukiyo-e', items: { colour: 'vivid-bright-red' } })
    expect(colours.slice(0, 2)).toEqual(['vivid-bright-red', 'from-style:ukiyo-e'])
    expect(colours.some((id) => id.startsWith('from-style:') && id !== 'from-style:ukiyo-e')).toBe(
      false,
    )
  })

  it('names options, the style own colour included', () => {
    expect(p.optionName('fonts', 'sora-figtree')).toBeTruthy()
    expect(p.optionName('colour', 'from-style:ukiyo-e')).toBe('From the style')
    expect(p.optionName('fonts', 'no-such')).toBe('no-such')
  })

  it('runs a seeded picture duel that converges', () => {
    const run = (pick: (a: string, b: string) => 'a' | 'b') => {
      const s = p.startSession(7)
      const seen: string[] = []
      while (!s.done()) {
        const { a, b } = s.round()
        seen.push(a, b)
        s.choose(pick(a, b))
      }
      return { seen, result: s.result(5) }
    }
    const lum = (pic: string) => card(pic.split('--')[0]!).facets.temperament.luminance
    const dark = run((a, b) => (lum(a) <= lum(b) ? 'a' : 'b'))
    expect(dark.seen.length).toBeGreaterThanOrEqual(8)
    expect(new Set(dark.seen).size).toBe(dark.seen.length)
    expect(dark.result).toHaveLength(5)
    expect(dark.result.every((id) => card(id).facets.temperament.luminance <= 0)).toBe(true)
    expect(run((a, b) => (lum(a) <= lum(b) ? 'a' : 'b'))).toEqual(dark)
  })
})
