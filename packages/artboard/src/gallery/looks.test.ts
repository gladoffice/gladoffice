// SPDX-License-Identifier: Apache-2.0
// The gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates › Gallery filters).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { flyThroughLooks } from '../fly-through/looks'
import { LOOK_GROUPS } from './look-groups'
import {
  countIds,
  groupLookChoices,
  lookChoices,
  flyThroughLookNames,
  withLooks,
  withStyle,
  withTag,
} from './looks'

const meta = (id: string, styles?: string[], looks?: string[]) =>
  ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    styles,
    looks,
  }) as TemplateMeta

const index = [
  meta('a', ['woodcut'], ['full-bleed', 'still-life']),
  meta('b', ['woodcut', 'ink-wash'], ['still-life']),
  meta('c', ['ink-wash'], ['typographic']),
  meta('d'),
]
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

describe('gallery filters', () => {
  it('a template matches any of the chosen looks; none chosen keeps every template', () => {
    expect(ids(withLooks(index, []))).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(withLooks(index, ['full-bleed']))).toEqual(['a'])
    expect(ids(withLooks(index, ['full-bleed', 'typographic']))).toEqual(['a', 'c'])
  })

  it('the style filter keeps the templates in that style; no style keeps every template', () => {
    expect(ids(withStyle(index, undefined))).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(withStyle(index, 'ink-wash'))).toEqual(['b', 'c'])
  })

  it('counts each style and look over the templates given', () => {
    expect(countIds(index, 'styles')).toEqual(
      new Map([
        ['woodcut', 2],
        ['ink-wash', 2],
      ]),
    )
    expect(countIds(withStyle(index, 'ink-wash'), 'looks')).toEqual(
      new Map([
        ['still-life', 1],
        ['typographic', 1],
      ]),
    )
  })

  it('lists the named looks most used first, then by name, and keeps chosen ones at 0', () => {
    const names = { 'full-bleed': 'Full bleed', 'still-life': 'Still life', typographic: 'Typo' }
    const counts = countIds(withStyle(index, 'ink-wash'), 'looks')
    expect(lookChoices(counts, names, 'en', ['full-bleed'])).toEqual([
      { id: 'still-life', name: 'Still life', count: 1 },
      { id: 'typographic', name: 'Typo', count: 1 },
      { id: 'full-bleed', name: 'Full bleed', count: 0 },
    ])
    // a look without a name in the file is not offered
    expect(lookChoices(new Map([['nameless', 3]]), names, 'en')).toEqual([])
  })

  it('the tag filter keeps templates with the tag in any of their languages', () => {
    const tagged = [
      { ...meta('own'), tags: ['Noir', 'blue'] },
      { ...meta('translated'), tags: ['schwarz'] },
      { ...meta('other'), tags: ['red'] },
    ]
    const translated = { translated: ['noir', '黑色电影'], other: ['rouge'] }
    expect(withTag(tagged, 'noir', translated).map((m) => m.id)).toEqual(['own', 'translated'])
    expect(withTag(tagged, '黑色电影', translated).map((m) => m.id)).toEqual(['translated'])
    // until the translated tags are in, the own ones
    expect(withTag(tagged, 'NOIR').map((m) => m.id)).toEqual(['own'])
    expect(withTag(tagged, undefined)).toBe(tagged)
  })

  // docs/spec/shell.md, Gallery filters › Looks: a look per fly-through kind, derived from the fly-through
  it('a fly-through gives its template one look per kind; no fly-through, none', () => {
    const page = {}
    expect(flyThroughLooks({ pages: [page] })).toEqual([])
    // a deck's fly-through is on the document, a website's on its pages
    expect(flyThroughLooks({ flyThrough: { kind: 'road' }, pages: [page] })).toEqual([
      'fly-through-road',
    ])
    expect(
      flyThroughLooks({
        pages: [{ flyThrough: { kind: 'strip' } }, page, { flyThrough: { kind: 'strip' } }],
      }),
    ).toEqual(['fly-through-strip'])
    // any kind, also one the editor does not name yet
    expect(flyThroughLooks({ flyThrough: { kind: 'canvas' }, pages: [page] })).toEqual([
      'fly-through-canvas',
    ])
  })

  // owner decision, 2026-11-29: two looks for what a fly-through does, after the kinds
  it('a stop that reveals gives the Zoom reveal look, a layer that draws the Background layers look', () => {
    const page = {}
    const stops = { p1: {}, p2: { reveal: true as const } }
    expect(flyThroughLooks({ flyThrough: { kind: 'canvas', stops }, pages: [page] })).toEqual([
      'fly-through-canvas',
      'fly-through-reveal',
    ])
    // a website's: on a page; once, however many fly-throughs reveal
    expect(
      flyThroughLooks({
        pages: [
          { flyThrough: { kind: 'road', stops } },
          { flyThrough: { kind: 'strip', stops, layers: [{ colors: ['#88ccff'] }] } },
        ],
      }),
    ).toEqual(['fly-through-road', 'fly-through-strip', 'fly-through-reveal', 'fly-through-layers'])
    // stops that do not reveal, and no layers, give neither
    expect(
      flyThroughLooks({ flyThrough: { kind: 'space', stops: { p1: {} }, layers: [] }, pages: [] }),
    ).toEqual(['fly-through-space'])
    // any content draws: a picture, an asset, colours, a theme's pieces
    for (const layer of [
      { src: 'data:image/png;base64,AA==' },
      { asset: 'layer-back', depth: 0.2 },
      { pieces: { assets: ['tree'], every: 200, lift: [0, 0.1] } },
    ])
      expect(
        flyThroughLooks({ flyThrough: { kind: 'fixed', layers: [layer] }, pages: [] }),
      ).toEqual(['fly-through-fixed', 'fly-through-layers'])
    // a layer with none of them is kept in the file but not drawn
    expect(
      flyThroughLooks({ flyThrough: { kind: 'fixed', layers: [{ depth: 0.5 }] }, pages: [] }),
    ).toEqual(['fly-through-fixed'])
  })

  it('names the fly-through looks with the Fly-through mode names, and filters by them', () => {
    expect(flyThroughLookNames()).toEqual({
      'fly-through-strip': 'Platformer',
      'fly-through-model': '3D object',
      'fly-through-road': 'Depth road',
      'fly-through-space': '3D space',
      'fly-through-canvas': '2D canvas',
      'fly-through-fixed': 'Fixed camera',
      'fly-through-reveal': 'Zoom reveal',
      'fly-through-layers': 'Background layers',
      'fly-through-canvas-foreground': 'Slides on a 2D canvas',
    })
    const withFlyThrough = [
      meta(
        'a',
        [],
        ['full-bleed', ...flyThroughLooks({ flyThrough: { kind: 'road' }, pages: [] })],
      ),
      meta('b', [], flyThroughLooks({ flyThrough: { kind: 'strip' }, pages: [] })),
      meta('c', [], ['full-bleed']),
    ]
    expect(ids(withLooks(withFlyThrough, ['fly-through-road']))).toEqual(['a'])
    expect(ids(withLooks(withFlyThrough, ['fly-through-strip', 'fly-through-road']))).toEqual([
      'a',
      'b',
    ])
    expect(lookChoices(countIds(withFlyThrough, 'looks'), flyThroughLookNames(), 'en')).toEqual([
      { id: 'fly-through-road', name: 'Depth road', count: 1 },
      { id: 'fly-through-strip', name: 'Platformer', count: 1 },
    ])
  })

  // docs/spec/shell.md, Gallery filters › Looks: the looks in groups
  it('every look of the vocabulary is in exactly one group, and every grouped look exists', () => {
    const rows = JSON.parse(
      readFileSync(new URL('../../../templates/looks/looks.json', import.meta.url), 'utf8'),
    ) as { id: string }[]
    const vocabulary = rows.map((row) => row.id)
    const grouped = LOOK_GROUPS.flatMap((group) => group.looks).filter(
      (id) => !id.startsWith('fly-through-'),
    )
    expect(vocabulary.filter((id) => !grouped.includes(id))).toEqual([])
    expect(grouped.filter((id) => !vocabulary.includes(id))).toEqual([])
    expect(grouped.filter((id, i) => grouped.indexOf(id) !== i)).toEqual([])
    // the first group is the fly-through kinds, whichever the editor has, then the three features
    expect(LOOK_GROUPS[0]!.looks).toEqual(Object.keys(flyThroughLookNames()))
    expect(LOOK_GROUPS[0]!.looks.slice(-3)).toEqual([
      'fly-through-reveal',
      'fly-through-layers',
      'fly-through-canvas-foreground',
    ])
  })

  it('lists the looks under headings in the fixed order, most used first within a group', () => {
    const names = {
      typographic: 'Typo',
      'full-bleed': 'Full bleed',
      asymmetric: 'Asymmetric',
      'still-life': 'Still life',
      'fly-through-road': 'Depth road',
      'dark-ground': 'Dark ground',
    }
    const counts = new Map([
      ['typographic', 5],
      ['full-bleed', 1],
      ['asymmetric', 4],
      ['still-life', 9],
      ['fly-through-road', 2],
      ['dark-ground', 0],
    ])
    // a look with no count is not offered; `dark-ground` is chosen, so it stays at 0
    const listed = groupLookChoices(lookChoices(counts, names, 'en', ['dark-ground']))
    expect(listed.map((c) => c.id)).toEqual([
      'group-fly-through',
      'fly-through-road',
      'group-layout',
      'asymmetric',
      'full-bleed',
      'group-type',
      'typographic',
      'group-colour',
      'dark-ground',
      'group-pictures',
      'still-life',
    ])
    // headings are named by the interface and hold the ids of the looks listed under them
    expect(listed.filter((c) => c.members).map((c) => [c.name, c.members])).toEqual([
      ['Fly-through', ['fly-through-road']],
      ['Layout & composition', ['asymmetric', 'full-bleed']],
      ['Type', ['typographic']],
      ['Colour & ground', ['dark-ground']],
      ['Pictures', ['still-life']],
    ])
    // a look in no group still shows, after the groups
    expect(groupLookChoices([{ id: 'new-look', name: 'New', count: 1 }]).map((c) => c.id)).toEqual([
      'new-look',
    ])
  })
})
