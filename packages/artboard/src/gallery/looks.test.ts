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
  stageLookNames,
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

  // docs/spec/shell.md, Gallery filters › Looks: a look per stage kind, derived from the stage
  it('a stage gives its template one look per kind; no stage, none', () => {
    const page = {}
    expect(flyThroughLooks({ pages: [page] })).toEqual([])
    // a deck's stage is on the document, a website's on its pages
    expect(flyThroughLooks({ stage: { kind: 'road' }, pages: [page] })).toEqual(['stage-road'])
    expect(
      flyThroughLooks({ pages: [{ stage: { kind: 'strip' } }, page, { stage: { kind: 'strip' } }] }),
    ).toEqual(['stage-strip'])
    // any kind, also one the editor does not name yet
    expect(flyThroughLooks({ stage: { kind: 'canvas' }, pages: [page] })).toEqual(['stage-canvas'])
  })

  it('names the stage looks with the Stage mode names, and filters by them', () => {
    expect(stageLookNames()).toEqual({
      'stage-strip': 'Platformer',
      'stage-model': '3D object',
      'stage-road': 'Depth road',
      'stage-space': '3D space',
      'stage-canvas': '2D canvas',
      'stage-fixed': 'Fixed camera',
    })
    const staged = [
      meta('a', [], ['full-bleed', ...flyThroughLooks({ stage: { kind: 'road' }, pages: [] })]),
      meta('b', [], flyThroughLooks({ stage: { kind: 'strip' }, pages: [] })),
      meta('c', [], ['full-bleed']),
    ]
    expect(ids(withLooks(staged, ['stage-road']))).toEqual(['a'])
    expect(ids(withLooks(staged, ['stage-strip', 'stage-road']))).toEqual(['a', 'b'])
    expect(lookChoices(countIds(staged, 'looks'), stageLookNames(), 'en')).toEqual([
      { id: 'stage-road', name: 'Depth road', count: 1 },
      { id: 'stage-strip', name: 'Platformer', count: 1 },
    ])
  })

  // docs/spec/shell.md, Gallery filters › Looks: the looks in groups
  it('every look of the vocabulary is in exactly one group, and every grouped look exists', () => {
    const rows = JSON.parse(
      readFileSync(new URL('../../../templates/looks/looks.json', import.meta.url), 'utf8'),
    ) as { id: string }[]
    const vocabulary = rows.map((row) => row.id)
    const grouped = LOOK_GROUPS.flatMap((group) => group.looks).filter(
      (id) => !id.startsWith('stage-'),
    )
    expect(vocabulary.filter((id) => !grouped.includes(id))).toEqual([])
    expect(grouped.filter((id) => !vocabulary.includes(id))).toEqual([])
    expect(grouped.filter((id, i) => grouped.indexOf(id) !== i)).toEqual([])
    // the first group is the stage kinds, whichever the editor has
    expect(LOOK_GROUPS[0]!.looks).toEqual(Object.keys(stageLookNames()))
  })

  it('lists the looks under headings in the fixed order, most used first within a group', () => {
    const names = {
      typographic: 'Typo',
      'full-bleed': 'Full bleed',
      asymmetric: 'Asymmetric',
      'still-life': 'Still life',
      'stage-road': 'Depth road',
      'dark-ground': 'Dark ground',
    }
    const counts = new Map([
      ['typographic', 5],
      ['full-bleed', 1],
      ['asymmetric', 4],
      ['still-life', 9],
      ['stage-road', 2],
      ['dark-ground', 0],
    ])
    // a look with no count is not offered; `dark-ground` is chosen, so it stays at 0
    const listed = groupLookChoices(lookChoices(counts, names, 'en', ['dark-ground']))
    expect(listed.map((c) => c.id)).toEqual([
      'group-fly-through',
      'stage-road',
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
      ['Fly-through', ['stage-road']],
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
