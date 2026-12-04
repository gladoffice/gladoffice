// SPDX-License-Identifier: Apache-2.0
// The libraries' addresses (docs/spec/libraries.md, 1 and 3).
import { expect, it } from 'vitest'
import {
  canInsertLibrary,
  libraryAddress,
  OVERLAY_LIBRARIES,
  parseLibraryAddress,
  splitOrigin,
  switchedView,
  withMode,
  withOrigin,
  type LibraryView,
  type OverlayLibrary,
} from '../src/libraries'
import { libraryLinkAddress } from '../src/new-links'

const open = (id: string) => id === 'tab-1' || id === 'tab-2'
const parse = (hash: string) => parseLibraryAddress(hash, open, true)

it("each library's address round-trips its category, search and origin", () => {
  const views: LibraryView[] = OVERLAY_LIBRARIES.flatMap((library) => [
    { library, category: 'nature', query: 'red fox', new: 'tab-1' },
    { library, query: 'rain & snow' },
    { library, category: 'interface', insert: 'tab-1' },
  ])
  views.push({ library: 'pictures', insert: 'tab-1', into: 'background' })
  for (const view of views) expect(parse(libraryAddress(view))).toEqual(view)
  expect(
    libraryAddress({ library: 'pictures', category: 'nature', query: 'red fox', new: 'tab-1' }),
  ).toBe('#/pictures?category=nature&q=red+fox&new=tab-1')
  expect(libraryAddress({ library: 'pictures', insert: 'tab-1', into: 'background' })).toBe(
    '#/pictures?insert=tab-1&into=background',
  )
  // the template gallery and the music library keep their own parameters, the origin after them
  expect(withOrigin('#/templates?category=designs', { new: 'tab-1' })).toBe(
    '#/templates?category=designs&new=tab-1',
  )
  expect(withOrigin('#/music-library', { new: 'tab-1' })).toBe('#/music-library?new=tab-1')
  expect(withOrigin('#/templates?q=a&new=old', {})).toBe('#/templates?q=a')
  expect(splitOrigin('style=world&new=tab-1', open)).toEqual({
    params: 'style=world',
    origin: { new: 'tab-1' },
  })
  // parameters without an origin are kept exactly as they were written
  expect(splitOrigin('q=rain+%26+snow&mood=calm')).toEqual({
    params: 'q=rain+%26+snow&mood=calm',
    origin: {},
  })
})

it('the former from is read as new', () => {
  expect(parse('#/pictures?category=nature&from=tab-1')).toEqual({
    library: 'pictures',
    category: 'nature',
    new: 'tab-1',
  })
  // the address it is rewritten to
  expect(libraryAddress(parse('#/sounds?from=tab-1')!)).toBe('#/sounds?new=tab-1')
  expect(splitOrigin('style=world&from=tab-1', open)).toEqual({
    params: 'style=world',
    origin: { new: 'tab-1' },
  })
  expect(withOrigin('#/templates?q=a&from=old', { new: 'tab-1' })).toBe('#/templates?q=a&new=tab-1')
})

it("the image library's address round-trips its type", () => {
  const view: LibraryView = {
    library: 'pictures',
    category: 'nature',
    query: 'fox',
    type: '3d',
    new: 'tab-1',
  }
  // a Type filter choice, after the search, before the origin
  expect(libraryAddress(view)).toBe('#/pictures?category=nature&q=fox&type=3d&new=tab-1')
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
  expect(parse('#/sounds?new=closed-tab')).toEqual({ library: 'sounds' })
  expect(parse('#/sounds?insert=closed-tab&into=background')).toEqual({ library: 'sounds' })
  // `into` only goes with `insert`
  expect(parse('#/pictures?new=tab-1&into=background')).toEqual({
    library: 'pictures',
    new: 'tab-1',
  })
  expect(parse('#/pictures?insert=tab-1&into=wall')).toEqual({
    library: 'pictures',
    insert: 'tab-1',
  })
  expect(splitOrigin('category=designs&new=closed-tab', open)).toEqual({
    params: 'category=designs',
    origin: {},
  })
  // a reloaded page has no tabs open yet
  expect(parseLibraryAddress('#/pictures?new=tab-1')).toEqual({ library: 'pictures' })
})

it("the tabs that can insert a library's items", () => {
  const can = (library: (typeof OVERLAY_LIBRARIES)[number]) =>
    ['image', 'svg', 'audio', 'design', 'slides', 'docs', 'sheets', 'music', 'pdf'].filter((kind) =>
      canInsertLibrary(library, kind),
    )
  // the item's own editor and the design editors (Design, Slides, Website & App, Video);
  // pictures and SVG assets also Docs and the PDF editor
  expect(can('pictures')).toEqual(['image', 'design', 'slides', 'docs', 'pdf'])
  expect(can('svg-assets')).toEqual(['svg', 'design', 'slides', 'docs', 'pdf'])
  expect(can('sounds')).toEqual(['audio', 'design', 'slides'])
})

it('a mode change replaces the origin', () => {
  const view: LibraryView = { library: 'pictures', category: 'nature', query: 'fox', type: '3d' }
  // from Home: New file has no origin; Insert into a tab names it
  expect(withMode(view, 'tab-2', {})).toEqual({ ...view, insert: 'tab-2' })
  expect(withMode({ ...view, insert: 'tab-2' }, undefined, {})).toEqual(view)
  // opened by a tab to insert: New file keeps that tab, to reuse it when it is empty
  const opener = { insert: 'tab-1', into: 'background' as const }
  expect(withMode({ ...view, ...opener }, undefined, opener)).toEqual({ ...view, new: 'tab-1' })
  // the background goes only with the tab that opened it for one
  expect(withMode({ ...view, new: 'tab-1' }, 'tab-1', opener)).toEqual({ ...view, ...opener })
  expect(withMode({ ...view, ...opener }, 'tab-2', opener)).toEqual({ ...view, insert: 'tab-2' })
  // opened by File › New from…: back to New file names that tab again
  expect(withMode({ ...view, insert: 'tab-2' }, undefined, { new: 'tab-1' })).toEqual({
    ...view,
    new: 'tab-1',
  })
  // the background is the pictures' only: after the switch to SVG it does not come back
  const svg: LibraryView = { library: 'svg-assets', query: 'fox' }
  expect(withMode({ ...svg, new: 'tab-1' }, 'tab-1', opener)).toEqual({ ...svg, insert: 'tab-1' })
})

it('an insert target that cannot take the items now falls back to New file', () => {
  // a locked tab, one whose editor is not up yet, another kind (libraries.md, 3)
  const takes = (id: string, insertOf?: string) => (insertOf ? id === 'tab-2' : open(id))
  expect(parseLibraryAddress('#/pictures?insert=tab-1', takes, true)).toEqual({
    library: 'pictures',
  })
  expect(parseLibraryAddress('#/pictures?insert=tab-2&into=background', takes, true)).toEqual({
    library: 'pictures',
    insert: 'tab-2',
    into: 'background',
  })
  // `into` stays the pictures'
  expect(parseLibraryAddress('#/svg-assets?insert=tab-2&into=background', takes, true)).toEqual({
    library: 'svg-assets',
    insert: 'tab-2',
  })
})

it('the library switch keeps the search words and the mode', () => {
  const kinds: Record<string, string> = { poster: 'design', photo: 'image', drawing: 'svg' }
  const kindOf = (id: string, library: OverlayLibrary) =>
    !!kinds[id] && canInsertLibrary(library, kinds[id]!)
  // the search and the insert target stay; the category and the type are the library's own
  expect(
    switchedView(
      { library: 'pictures', category: 'nature', query: 'fox', type: '3d', insert: 'poster' },
      'svg-assets',
      kindOf,
    ),
  ).toEqual({ library: 'svg-assets', query: 'fox', insert: 'poster' })
  expect(
    switchedView({ library: 'svg-assets', query: 'cat', insert: 'poster' }, 'pictures', kindOf),
  ).toEqual({ library: 'pictures', query: 'cat', insert: 'poster' })
  // New file keeps its tab
  expect(switchedView({ library: 'pictures', new: 'photo' }, 'svg-assets', kindOf)).toEqual({
    library: 'svg-assets',
    new: 'photo',
  })
  expect(switchedView({ library: 'pictures' }, 'svg-assets', kindOf)).toEqual({
    library: 'svg-assets',
  })
  // a target that cannot take the other library's items: New file from it
  expect(switchedView({ library: 'pictures', insert: 'photo' }, 'svg-assets', kindOf)).toEqual({
    library: 'svg-assets',
    new: 'photo',
  })
  // the background is the pictures' only
  expect(
    switchedView(
      { library: 'pictures', insert: 'poster', into: 'background' },
      'svg-assets',
      kindOf,
    ),
  ).toEqual({ library: 'svg-assets', insert: 'poster' })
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
