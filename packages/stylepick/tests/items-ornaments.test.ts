// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { GEOMETRIC_SETS, type OrnamentValues } from '../src/items/ornaments'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { harvestOrnaments, roleColours } from '../tools/items/harvest-ornaments'
import { checkOrnaments } from '../tools/lib/item-checks'

const el = (o: object) => ({ id: 'e', x: 0, y: 0, width: 40, height: 40, ...o })
type Templates = Parameters<typeof harvestOrnaments>[0]
const template = (styles: string[], elements: object[]) =>
  ({ id: 't', styles, pages: [{ elements }] }) as unknown as Templates[number]
const assets: Record<string, string> = {
  'leafy.svg':
    '<svg viewBox="0 0 10 10"><path d="M0 0L10 10" fill="#cc3311" stroke="#FFFFFF"/></svg>',
  'words.svg': '<svg viewBox="0 0 10 10"><text>Hi</text></svg>',
}
const categoryOf = (style: string) => ({ 'ukiyo-e': 'printmaking/japanese-woodblock' })[style]

describe('ornament library', () => {
  test('harvest keeps vector pieces and drops raster, text and SVG with text', () => {
    const sets = harvestOrnaments(
      [
        template(
          ['ukiyo-e'],
          [
            el({ type: 'shape', shapeId: 'leaf', deco: 'ornament', ornamentKind: 'corner' }),
            el({ type: 'shape', shapeId: 'star-5', deco: 'ornament', ornamentKind: 'sticker' }),
            el({ type: 'image', src: 'asset:photo.webp', deco: 'ornament', ornamentKind: 'edge' }),
            el({ type: 'image', src: 'asset:words.svg', deco: 'ornament', ornamentKind: 'frame' }),
            el({ type: 'text', text: '✦', deco: 'ornament', ornamentKind: 'divider' }),
          ],
        ),
      ],
      (file) => assets[file] ?? null,
      categoryOf,
    )
    expect(sets).toHaveLength(1)
    expect(Object.keys(sets[0]!.values.pieces).sort()).toEqual(['corner', 'sticker'])
    expect(sets[0]!.values.pieces.corner).toEqual({ shape: 'leaf', role: 'primary' })
  })

  test('a harvested set is named after its category', () => {
    const sets = harvestOrnaments(
      [
        template(
          ['ukiyo-e'],
          [
            el({ type: 'shape', shapeId: 'leaf', deco: 'ornament', ornamentKind: 'corner' }),
            el({ type: 'shape', shapeId: 'star-5', deco: 'ornament', ornamentKind: 'sticker' }),
          ],
        ),
      ],
      () => null,
      categoryOf,
      (c) => ({ en: `name of ${c}` }),
    )
    expect(sets[0]!.name).toEqual({ en: 'name of printmaking/japanese-woodblock' })
  })

  test('SVG colours become colour roles', () => {
    expect(roleColours(assets['leafy.svg']!)).toBe(
      '<svg viewBox="0 0 10 10"><path d="M0 0L10 10" fill="var(--role-primary)" stroke="var(--role-ground)"/></svg>',
    )
  })

  test('geometric sets are deterministic and have at least two kinds each', () => {
    expect(GEOMETRIC_SETS).toHaveLength(20)
    // the committed library holds the code sets exactly as the code draws them
    const committed = new Map(
      readJson<ItemOption<OrnamentValues>[]>('data/items/ornaments.json').map((o) => [
        o.id,
        o.values,
      ]),
    )
    for (const s of GEOMETRIC_SETS) expect(committed.get(s.id), s.id).toEqual(s.values)
    for (const s of GEOMETRIC_SETS)
      expect(Object.keys(s.values.pieces).length, s.id).toBeGreaterThanOrEqual(2)
  })

  test('the library file passes the checker', () => {
    const options = readJson<ItemOption<OrnamentValues>[]>('data/items/ornaments.json')
    const bad: string[] = []
    for (const o of options) checkOrnaments(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
    expect(options.length).toBeGreaterThanOrEqual(20)
  })

  test('the checker rejects text, raw colours, unknown shapes and unknown kinds', () => {
    const bad: string[] = []
    checkOrnaments(
      {
        pieces: {
          corner: { svg: '<svg><text>x</text></svg>', aspect: 1 },
          sticker: { svg: '<svg><path fill="#123456"/></svg>', aspect: 1 },
          edge: { shape: 'teapot', role: 'primary' },
          ribbon: { shape: 'leaf', role: 'primary' },
        },
      },
      (m) => bad.push(m),
    )
    expect(bad).toEqual([
      'corner: SVG with text or an image',
      'corner: not drawn for the top left (its centre lies elsewhere)',
      'sticker: raw colour fill=#123456',
      'edge: unknown shape teapot',
      'unknown kind ribbon',
    ])
  })

  test('the checker allows only plain vector SVG coloured by roles', () => {
    const bad = [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"><path d="M0 0"/></svg>',
      '<svg><foreignObject><div/></foreignObject></svg>',
      '<svg><use href="https://x.test/y.svg#a"/></svg>',
      '<svg><path style="fill:url(http://x.test/p)"/></svg>',
      '<svg><path fill="navy"/></svg>',
      '<svg><path fill="#11223344"/></svg>',
      '<svg><path fill="rgb(1,2,3)"/></svg>',
      '<svg><path fill="var(--role-foo)"/></svg>',
      '<!DOCTYPE svg><svg/>',
    ]
    for (const svg of bad) {
      const errors: string[] = []
      checkOrnaments({ pieces: { corner: { svg, aspect: 1 } } }, (m) => errors.push(m))
      expect(errors.length, svg).toBeGreaterThan(0)
    }
    const errors: string[] = []
    const good =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop stop-color="var(--role-accent)"/></linearGradient></defs><path d="M0 0" fill="url(#g)" stroke="var(--role-primary)"/><circle r="1" fill="none"/></svg>'
    checkOrnaments({ pieces: { corner: { svg: good, aspect: 1 } } }, (m) => errors.push(m))
    expect(errors).toEqual([])
  })

  test('harvested paths keep the artboard 0–100 box and cannot inject markup', () => {
    const sets = harvestOrnaments(
      [
        template(
          ['ukiyo-e'],
          [
            el({
              type: 'shape',
              path: 'M0 0 L100 0 L100 100 Z',
              width: 300,
              height: 20,
              deco: 'ornament',
              ornamentKind: 'divider',
            }),
            el({ type: 'shape', path: 'M0 0" onload="x', deco: 'ornament', ornamentKind: 'edge' }),
            el({ type: 'shape', shapeId: 'leaf', deco: 'ornament', ornamentKind: 'corner' }),
          ],
        ),
      ],
      () => null,
      categoryOf,
    )
    const pieces = sets[0]!.values.pieces
    expect(Object.keys(pieces).sort()).toEqual(['corner', 'divider'])
    expect((pieces.divider as { svg: string }).svg).toContain(
      'viewBox="0 0 100 100" preserveAspectRatio="none"',
    )
  })
})

describe('ornament piece checks', () => {
  const messages = (svg: string, kind = 'corner') => {
    const out: string[] = []
    checkOrnaments({ pieces: { [kind]: { svg, aspect: 1 } } }, (m) => out.push(m))
    return out
  }
  const corner = (d: string, g = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${g ? `<g transform="${g}">` : ''}<path d="${d}" fill="var(--role-primary)"/>${g ? '</g>' : ''}</svg>`

  test('every piece stays within 32 KB once encoded', () => {
    const big = corner(`M2 2${' L3 3'.repeat(9000)}`)
    expect(messages(big).join()).toMatch(/32 KB/)
  })

  test('corners face the top left', () => {
    expect(messages(corner('M2 38V2H38'))).toEqual([])
    expect(messages(corner('M38 2V38H2'))).toEqual([expect.stringMatching(/top left/)])
    expect(messages(corner('M2 38V2H38', 'translate(40 40) scale(-1 -1)'))).toEqual([
      expect.stringMatching(/top left/),
    ])
    expect(messages(corner('M38 2V38H2'), 'sticker')).toEqual([])
  })

  test('every committed piece passes', () => {
    const bad: string[] = []
    for (const o of readJson<ItemOption<OrnamentValues>[]>('data/items/ornaments.json'))
      checkOrnaments(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
  })
})
