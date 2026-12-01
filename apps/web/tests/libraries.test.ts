// SPDX-License-Identifier: Apache-2.0
// The libraries' addresses (docs/spec/libraries.md, 1).
import { expect, it } from 'vitest'
import {
  libraryAddress,
  OVERLAY_LIBRARIES,
  parseLibraryAddress,
  splitOrigin,
  withOrigin,
  type LibraryView,
} from '../src/libraries'
import { libraryLinkAddress } from '../src/new-links'

const open = (id: string) => id === 'tab-1'
const parse = (hash: string) => parseLibraryAddress(hash, open, true)

it("each library's address round-trips its category, search and origin", () => {
  const views: LibraryView[] = OVERLAY_LIBRARIES.flatMap((library) => [
    { library, category: 'nature', query: 'red fox', from: 'tab-1' },
    { library, query: 'rain & snow' },
    { library, category: 'interface', insert: 'tab-1' },
  ])
  views.push({ library: 'pictures', insert: 'tab-1', into: 'background' })
  for (const view of views) expect(parse(libraryAddress(view))).toEqual(view)
  expect(
    libraryAddress({ library: 'pictures', category: 'nature', query: 'red fox', from: 'tab-1' }),
  ).toBe('#/pictures?category=nature&q=red+fox&from=tab-1')
  expect(libraryAddress({ library: 'pictures', insert: 'tab-1', into: 'background' })).toBe(
    '#/pictures?insert=tab-1&into=background',
  )
  // the template gallery and the music library keep their own parameters, the origin after them
  expect(withOrigin('#/templates?category=designs', { from: 'tab-1' })).toBe(
    '#/templates?category=designs&from=tab-1',
  )
  expect(withOrigin('#/music-library', { from: 'tab-1' })).toBe('#/music-library?from=tab-1')
  expect(withOrigin('#/templates?q=a&from=old', {})).toBe('#/templates?q=a')
  expect(splitOrigin('style=world&from=tab-1', open)).toEqual({
    params: 'style=world',
    origin: { from: 'tab-1' },
  })
  // parameters without an origin are kept exactly as they were written
  expect(splitOrigin('q=rain+%26+snow&mood=calm')).toEqual({
    params: 'q=rain+%26+snow&mood=calm',
    origin: {},
  })
})

it("the image library's address round-trips its type", () => {
  const view: LibraryView = {
    library: 'pictures',
    category: 'nature',
    query: 'fox',
    type: '3d',
    from: 'tab-1',
  }
  // a Type filter choice, after the search, before the origin
  expect(libraryAddress(view)).toBe('#/pictures?category=nature&q=fox&type=3d&from=tab-1')
  expect(parse(libraryAddress(view))).toEqual(view)
  expect(parse('#/pictures?type=illustration')).toEqual({
    library: 'pictures',
    type: 'illustration',
  })
  // Any is the default: left out
  expect(libraryAddress({ library: 'pictures', type: '' })).toBe('#/pictures')
  // an unknown type (a fine medium too) is dropped, and only the image library has a type
  expect(parse('#/pictures?type=watercolour')).toEqual({ library: 'pictures' })
  expect(libraryAddress({ library: 'pictures', type: 'watercolour' })).toBe('#/pictures')
  expect(parse('#/sounds?type=photo')).toEqual({ library: 'sounds' })
  expect(libraryAddress({ library: 'sounds', type: 'photo' })).toBe('#/sounds')
})

it('the default view of a library is its bare address', () => {
  expect(libraryAddress({ library: 'pictures' })).toBe('#/pictures')
  expect(libraryAddress({ library: 'svg-assets', query: '  ' })).toBe('#/svg-assets')
  expect(libraryAddress({ library: 'sounds' })).toBe('#/sounds')
  expect(parse('#/pictures')).toEqual({ library: 'pictures' })
  expect(parse('#sounds/')).toEqual({ library: 'sounds' })
  // other addresses are not a library's
  expect(parse('#/picturesx')).toBeUndefined()
  expect(parse('#/music-library')).toBeUndefined()
  // with SVG off there is no SVG asset library
  expect(parseLibraryAddress('#/svg-assets', open, false)).toBeUndefined()
})

it('unknown parameters and a tab that is not open are dropped', () => {
  expect(parse('#/pictures?colour=red&category=Nature!&q=sky')).toEqual({
    library: 'pictures',
    query: 'sky',
  })
  expect(parse('#/sounds?from=closed-tab')).toEqual({ library: 'sounds' })
  expect(parse('#/sounds?insert=closed-tab&into=background')).toEqual({ library: 'sounds' })
  // `into` only goes with `insert`
  expect(parse('#/pictures?from=tab-1&into=background')).toEqual({
    library: 'pictures',
    from: 'tab-1',
  })
  expect(parse('#/pictures?insert=tab-1&into=wall')).toEqual({
    library: 'pictures',
    insert: 'tab-1',
  })
  expect(splitOrigin('category=designs&from=closed-tab', open)).toEqual({
    params: 'category=designs',
    origin: {},
  })
  // a reloaded page has no tabs open yet
  expect(parseLibraryAddress('#/pictures?from=tab-1')).toEqual({ library: 'pictures' })
})

it('the old library new-links become the library addresses', () => {
  expect(libraryLinkAddress('#/new/image?library', true)).toBe('#/pictures')
  expect(libraryLinkAddress('#/new/photo?library=1', true)).toBe('#/pictures')
  expect(libraryLinkAddress('#/new/svg?assets', true)).toBe('#/svg-assets')
  expect(libraryLinkAddress('#/new/audio?sounds', true)).toBe('#/sounds')
  expect(libraryLinkAddress('#/new/image', true)).toBeUndefined()
  expect(libraryLinkAddress('#/new/doc?sounds', true)).toBeUndefined()
  expect(libraryLinkAddress('#/pictures', true)).toBeUndefined()
  // with SVG off its old link is an unknown type
  expect(libraryLinkAddress('#/new/svg?assets', false)).toBeUndefined()
})
