// SPDX-License-Identifier: Apache-2.0
// docs/spec/libraries.md, 8. Browse order: the SVG asset library's order without a search.
import { describe, expect, it } from 'vitest'
import { assetUses } from '../../../tools/svg-assets/usage.mjs'
import { SVG_BATCHES, svgBrowseOrder, type OrderedEntry } from './library-order'
import { SVG_ASSET_CATEGORIES, filterSvgAssets, type SvgAsset } from './samples'

const entry = (id: string, category: string, rig = 'none', batch: string | null = 'P1') => ({
  id,
  category,
  rig,
  batch,
})
const ids = (list: readonly OrderedEntry[]) => list.map((e) => e.id)

describe('the SVG asset browse order', () => {
  it('the SVG browse order is the category rail, then most used, rigged characters, newest batch and id', () => {
    const entries = [
      entry('animals-b', 'animals'),
      entry('animals-a', 'animals'),
      entry('objects-still', 'objects', 'none', 'RG2-D03e'),
      entry('objects-door', 'objects', 'parts'),
      entry('objects-used', 'objects', 'none', 'P1'),
      entry('people-cat', 'people', 'quadruped-v1', 'P1'),
      entry('people-new', 'people', 'humanoid-v1', 'RG2-D01'),
      entry('people-pixel', 'people', 'frames', 'MP1'),
      entry('tiles-x', 'tiles'),
    ]
    const uses = { 'objects-used': 3, 'animals-b': 1 }
    expect(ids(svgBrowseOrder(entries, SVG_ASSET_CATEGORIES, uses))).toEqual([
      // people first, as the rail: characters newest batch first, then the pixel frames
      'people-new',
      'people-cat',
      'people-pixel',
      // animals: the used one first
      'animals-b',
      'animals-a',
      // objects: the used still before the moving door, the door before the newer still
      'objects-used',
      'objects-door',
      'objects-still',
      'tiles-x',
    ])
  })

  it('a batch the list does not hold is the newest and a missing one the oldest', () => {
    expect(SVG_BATCHES[0]).toBe('P1')
    const entries = [
      entry('a-none', 'people', 'none', null),
      entry('b-old', 'people', 'none', 'P1'),
      entry('c-last', 'people', 'none', SVG_BATCHES.at(-1)!),
      entry('d-next', 'people', 'none', 'RG9-D99'),
    ]
    expect(ids(svgBrowseOrder(entries, SVG_ASSET_CATEGORIES, {}))).toEqual([
      'd-next',
      'c-last',
      'b-old',
      'a-none',
    ])
  })

  it('a template that uses an SVG asset moves it up', () => {
    const entries = [entry('objects-a', 'objects'), entry('objects-z', 'objects')]
    const template = (assetId: string) => ({ pages: [{ elements: [{ type: 'group', assetId }] }] })
    const order = (templates: object[]) =>
      ids(svgBrowseOrder(entries, SVG_ASSET_CATEGORIES, Object.fromEntries(assetUses(templates))))
    expect(order([])).toEqual(['objects-a', 'objects-z'])
    expect(order([template('objects-z')])).toEqual(['objects-z', 'objects-a'])
  })

  it('the picker browses in the browse order and searches in its own', () => {
    const asset = (id: string, browse?: number): SvgAsset => ({
      id,
      name: id,
      tags: [],
      width: 1,
      height: 1,
      animated: false,
      thumb: '',
      url: '',
      words: `${id} lamp`,
      category: 'objects',
      ...(browse === undefined ? {} : { library: true as const, browse }),
    })
    // the samples first in their own order, then the library by its browse place
    const assets = [asset('sample-2'), asset('lib-x', 1), asset('sample-1'), asset('lib-y', 0)]
    expect(filterSvgAssets(assets, {}).shown.map((a) => a.id)).toEqual([
      'sample-2',
      'sample-1',
      'lib-y',
      'lib-x',
    ])
    expect(filterSvgAssets(assets, { category: 'objects' }).shown.map((a) => a.id)).toEqual([
      'sample-2',
      'sample-1',
      'lib-y',
      'lib-x',
    ])
    expect(filterSvgAssets(assets, { query: 'lamp' }).shown.map((a) => a.id)).toEqual([
      'sample-2',
      'lib-x',
      'sample-1',
      'lib-y',
    ])
  })
})
