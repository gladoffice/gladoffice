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
    expect(JSON.stringify(GEOMETRIC_SETS)).toBe(JSON.stringify(GEOMETRIC_SETS))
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
      'sticker: raw colour in SVG',
      'edge: unknown shape teapot',
      'unknown kind ribbon',
    ])
  })
})
