// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links).
import { expect, it } from 'vitest'
import { listHomeCategories, readHashRoute, SCENE_LIST_ROUTE, viewerKinds } from '../src/file-kind'
import {
  IMAGE_LIBRARY_ROUTE,
  musicPieceRoute,
  newCardRoute,
  newRoute,
  SOUND_EFFECTS_ROUTE,
  SVG_ASSETS_ROUTE,
} from '../src/new-links'

// with 3D on: every link (scene3d.md, Feature switch)
const route = (hash: string, with3d = true) => newRoute(readHashRoute(hash), with3d)
const homeCategories = listHomeCategories(true)

it('new links name a document and its first format', () => {
  const cases: [string, string, string | undefined][] = [
    ...['doc', 'docs', 'document'].map((a): [string, string, undefined] => [a, 'docs', undefined]),
    ...['docx', 'word'].map((a): [string, string, string] => [a, 'docs', 'docx']),
    ...['sheet', 'sheets', 'spreadsheet'].map((a): [string, string, undefined] => [
      a,
      'sheets',
      undefined,
    ]),
    // Sheets has no CSV start: csv is a workbook
    ...['xlsx', 'xls', 'excel', 'csv'].map((a): [string, string, string] => [a, 'sheets', 'xlsx']),
    ...['slides', 'slide', 'presentation'].map((a): [string, string, undefined] => [
      a,
      'slides',
      undefined,
    ]),
    ...['pptx', 'ppt', 'powerpoint'].map((a): [string, string, string] => [a, 'slides', 'pptx']),
    ['pdf', 'pdf', undefined],
    ['design', 'design', undefined],
    ...['site', 'app', 'website', 'web', 'mobile'].map((a): [string, string, undefined] => [
      a,
      'web',
      undefined,
    ]),
    ...['text', 'txt', 'code'].map((a): [string, string, undefined] => [a, 'code', undefined]),
    ...['md', 'markdown'].map((a): [string, string, string] => [a, 'code', 'md']),
    ...['music', 'sound', 'song', 'score', 'scores'].map((a): [string, string, undefined] => [
      a,
      'music',
      undefined,
    ]),
    // the SVG editor (svg-editor.md, Shell)
    ...['svg', 'vector', 'drawing'].map((a): [string, string, undefined] => [a, 'svg', undefined]),
    // a new video document (video.md, 2)
    ...['video', 'movie', 'clip'].map((a): [string, string, undefined] => [a, 'movie', undefined]),
  ]
  for (const [alias, category, format] of cases)
    expect(route(`#/new/${alias}`), alias).toEqual({
      target: { category, ...(format ? { format } : {}) },
    })
})

it('a new link ignores case and sends an unknown type to Home', () => {
  expect(route('#/new/DocX')).toEqual({ target: { category: 'docs', format: 'docx' } })
  expect(route('#/new/Word/')).toEqual({ target: { category: 'docs', format: 'docx' } })
  expect(route('#/new/slides?x=1')).toEqual({ target: { category: 'slides' } })
  // Home: `new`, an unknown type, and html, which no longer is an alias
  for (const hash of ['#/new', '#/new/', '#/new/nothing', '#/new/html', '#/new/doc/extra'])
    expect(route(hash), hash).toEqual({})
  // other routes are not new links
  for (const hash of ['#/home', '#/newer', '#/2f6c-tab', '#/templates/new'])
    expect(route(hash), hash).toBeUndefined()
})

it('each Home card has a new link', () => {
  expect(homeCategories.map(({ id }) => newCardRoute(id))).toEqual([
    '#/new/doc',
    '#/new/sheet',
    '#/new/slides',
    '#/new/design',
    '#/new/site',
    '#/new/video',
    '#/new/pdf',
    '#/new/image',
    '#/new/svg',
    '#/new/text',
    '#/new/music',
    '#/new/audio',
    '#/new/3d',
  ])
  for (const { id } of homeCategories)
    expect(route(newCardRoute(id))).toEqual({ target: { category: id } })
})

it('the Image app opens from #/new/image and from the old #/new/picture and #/new/photo links', () => {
  // the app is called Image and its slug and kind id are image (owner decisions 2026-11-11, 2026-11-14)
  for (const alias of ['image', 'picture', 'photo', 'Picture', 'IMAGE'])
    expect(route(`#/new/${alias}`), alias).toEqual({ target: { category: 'image' } })
  expect(newCardRoute('image')).toBe('#/new/image')
})

it("a viewer's new link names its viewer", () => {
  // the Video viewer is `player`: `video` makes a new video document (video.md, 2)
  for (const kind of viewerKinds.filter((kind) => kind !== 'video'))
    expect(route(`#/new/${kind}`)).toEqual({ target: { category: kind } })
  expect(route('#/new/Player')).toEqual({ target: { category: 'video' } })
  // the hex viewer has no new link: only a file nothing else opens lands there
  expect(route('#/new/hex')).toEqual({})
})

it('/new/video opens a new video', () => {
  expect(route('#/new/video')).toEqual({ target: { category: 'movie' } })
  expect(route('#/new/Video/')).toEqual({ target: { category: 'movie' } })
  expect(newCardRoute('movie')).toBe('#/new/video')
})

it('a music new link may name a library piece', () => {
  const id = 'classical-beethoven-fur-elise'
  expect(musicPieceRoute(id)).toBe(`#/new/music?piece=${id}`)
  expect(route(musicPieceRoute(id))).toEqual({ target: { category: 'music', piece: id } })
  expect(route(musicPieceRoute('a b/c'))).toEqual({ target: { category: 'music', piece: 'a b/c' } })
  expect(route('#/new/song?piece=x&lang=fr')).toEqual({ target: { category: 'music', piece: 'x' } })
  // only music takes a piece; an empty one is a new song
  expect(route('#/new/doc?piece=x')).toEqual({ target: { category: 'docs' } })
  expect(route('#/new/music?piece=')).toEqual({ target: { category: 'music' } })
})

it('a 3D new link may ask for the sample scene list (scene3d.md, New from template)', () => {
  expect(route(SCENE_LIST_ROUTE)).toEqual({ target: { category: 'scene3d', scenes: true } })
  expect(route('#/new/scene?scenes=1')).toEqual({ target: { category: 'scene3d', scenes: true } })
  // only 3D takes it
  expect(route('#/new/doc?scenes')).toEqual({ target: { category: 'docs' } })
  expect(route('#/new/3d')).toEqual({ target: { category: 'scene3d' } })
})

it('an SVG new link may ask for the SVG assets (svg-editor.md, SVG assets)', () => {
  expect(SVG_ASSETS_ROUTE).toBe('#/new/svg?assets')
  expect(route(SVG_ASSETS_ROUTE)).toEqual({ target: { category: 'svg', assets: true } })
  expect(route('#/new/vector?assets=1')).toEqual({ target: { category: 'svg', assets: true } })
  // only the SVG Vector editor takes it; with SVG off it falls back like an unknown type
  expect(route('#/new/doc?assets')).toEqual({ target: { category: 'docs' } })
  expect(newRoute(readHashRoute(SVG_ASSETS_ROUTE), true, false)).toEqual({})
})

it('the library new link makes an Image tab with the library template', () => {
  expect(IMAGE_LIBRARY_ROUTE).toBe('#/new/image?library')
  expect(route(IMAGE_LIBRARY_ROUTE)).toEqual({ target: { category: 'image', library: true } })
  expect(route('#/new/photo?library=1')).toEqual({ target: { category: 'image', library: true } })
  // only the Image editor takes it
  expect(route('#/new/doc?library')).toEqual({ target: { category: 'docs' } })
  expect(route('#/new/image')).toEqual({ target: { category: 'image' } })
})

it('the sounds new link makes an Audio tab with the sound effects template', () => {
  expect(SOUND_EFFECTS_ROUTE).toBe('#/new/audio?sounds')
  expect(route(SOUND_EFFECTS_ROUTE)).toEqual({ target: { category: 'audio', sounds: true } })
  expect(route('#/new/wav?sounds=1')).toEqual({ target: { category: 'audio', sounds: true } })
  // only the Audio editor takes it
  expect(route('#/new/doc?sounds')).toEqual({ target: { category: 'docs' } })
  expect(route('#/new/audio')).toEqual({ target: { category: 'audio' } })
})

it('with 3D off its links fall back like an unknown type (scene3d.md, Feature switch)', () => {
  for (const hash of ['#/new/3d', '#/new/scene', '#/new/glb', SCENE_LIST_ROUTE])
    expect(route(hash, false), hash).toEqual({})
  expect(newRoute(readHashRoute('#/new/3d'))).toEqual({})
  // the viewer's link stays
  expect(route('#/new/model', false)).toEqual({ target: { category: 'model' } })
  expect(listHomeCategories(false).map(({ id }) => newCardRoute(id))).not.toContain('#/new/3d')
})

it('with SVG or Video off their links fall back like an unknown type (Feature switches)', () => {
  const off = (hash: string, withSvg: boolean, withVideo: boolean) =>
    newRoute(readHashRoute(hash), true, withSvg, withVideo)
  for (const hash of ['#/new/svg', '#/new/vector', '#/new/drawing'])
    expect(off(hash, false, true), hash).toEqual({})
  for (const hash of ['#/new/video', '#/new/movie', '#/new/clip'])
    expect(off(hash, true, false), hash).toEqual({})
  // the Video viewer's link stays
  expect(off('#/new/player', true, false)).toEqual({ target: { category: 'video' } })
  expect(off('#/new/svg', true, true)).toEqual({ target: { category: 'svg' } })
  expect(off('#/new/video', true, true)).toEqual({ target: { category: 'movie' } })
  // on by default
  expect(newRoute(readHashRoute('#/new/svg'))).toEqual({ target: { category: 'svg' } })
})
