// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { importSets, type DrawnSet } from '../tools/items/import-ornaments'

const svg = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><path d="M0 0H${w}" stroke="var(--role-primary)"/></svg>`
const set = (id: string, extra: Partial<DrawnSet['pieces']> = {}): DrawnSet => ({
  id,
  name: 'Hooked weft',
  pieces: {
    corner: { svg: svg(48, 48), aspect: 1 },
    divider: { svg: svg(144, 12), aspect: 12 },
    sticker: { svg: svg(40, 40), aspect: 1 },
    ...extra,
  },
})
const categories = new Map([['crafts-folk-weaving-carpets', 'crafts-folk/weaving-carpets']])
const accepted = (ids: string[]) => new Map(ids.map((id) => [id, 'accepted']))

describe('importSets', () => {
  it('turns an accepted set into an option suited to its category', () => {
    const { options, problems } = importSets(
      [set('crafts-folk-weaving-carpets')],
      accepted(['crafts-folk-weaving-carpets']),
      categories,
    )
    expect(problems).toEqual([])
    expect(options).toHaveLength(1)
    expect(options[0]!.id).toBe('set-crafts-folk-weaving-carpets')
    expect(options[0]!.name).toEqual({ en: 'Hooked weft' })
    expect(options[0]!.suits).toEqual({ categories: ['crafts-folk/weaving-carpets'] })
    expect(Object.keys(options[0]!.values.pieces)).toEqual(['corner', 'divider', 'sticker'])
  })

  it('skips sets that are not accepted', () => {
    const { options } = importSets(
      [set('crafts-folk-weaving-carpets')],
      new Map([['crafts-folk-weaving-carpets', 'needs-human']]),
      categories,
    )
    expect(options).toEqual([])
  })

  it('rejects unsafe, oversized, off-palette or misshapen pieces and unknown groups', () => {
    const bad = set('crafts-folk-weaving-carpets', {
      edge: { svg: svg(120, 10).replace('<path', '<path onload="x()"'), aspect: 12 },
      frame: {
        svg: svg(140, 100).replace('</svg>', `<!--${'x'.repeat(4100)}--></svg>`),
        aspect: 1.4,
      },
      sticker: { svg: svg(40, 40).replace('var(--role-primary)', '#123456'), aspect: 1 },
      corner: { svg: svg(48, 48), aspect: 0 },
    })
    const { options, problems } = importSets(
      [bad, set('nowhere-group')],
      accepted(['crafts-folk-weaving-carpets', 'nowhere-group']),
      categories,
    )
    expect(options).toEqual([])
    expect(problems.join('\n')).toMatch(/edge: event handler/)
    expect(problems.join('\n')).toMatch(/frame: over 4096 bytes/)
    expect(problems.join('\n')).toMatch(/sticker: raw colour/)
    expect(problems.join('\n')).toMatch(/corner: aspect/)
    expect(problems.join('\n')).toMatch(/nowhere-group: unknown group/)
  })
})
