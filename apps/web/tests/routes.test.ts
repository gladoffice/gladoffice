// SPDX-License-Identifier: Apache-2.0
// Shareable template links (docs/spec/shell.md, Home › Templates › Links).
import { expect, it } from 'vitest'
import {
  MUSIC_LIBRARY_ROUTE,
  musicLibraryParams,
  galleryRoute,
  readHashRoute,
  showcaseRoute,
  templateRoute,
} from '../src/file-kind'
import { galleryHref, templateHref } from '../../../packages/artboard/src/gallery/galleryUrl'

it('template routes name a template or the gallery', () => {
  const route = (hash: string) => templateRoute(readHashRoute(hash))
  expect(route('#/templates/accra-vinyl-listening-astra150')).toEqual({
    id: 'accra-vinyl-listening-astra150',
  })
  expect(route('#/templates')).toEqual({ params: '' })
  expect(route('#/templates/')).toEqual({ params: '' })
  expect(route('#/templates/a%20b')).toEqual({ id: 'a b' })
  // the gallery's filters, which the gallery reads (galleryUrl.ts)
  expect(route('#/templates?category=poster')).toEqual({ params: 'category=poster' })
  // each parameter decodes on its own: an encoded & stays in its value
  expect(route('#/templates?tag=a%26b&size=525x300')).toEqual({
    params: 'tag=a%26b&size=525x300',
  })
  expect(route(galleryRoute('social-post'))).toEqual({ params: 'category=social-post' })
  expect(route(galleryRoute())).toEqual({ params: '' })
  // Home's gallery links are the gallery's own addresses
  expect(galleryRoute('social-post')).toBe(galleryHref({ category: 'social-post' }))
  expect(galleryRoute()).toBe(galleryHref())
  // a preview's address
  expect(templateHref('a b')).toBe('#/templates/a%20b')
  expect(route(templateHref('a b'))).toEqual({ id: 'a b' })
  expect(route('#/templates?other=1')).toEqual({ params: 'other=1' })
  // tabs and Home are not template routes
  expect(route('#/home')).toBeUndefined()
  expect(route('#/2f6c1d0e-tab')).toBeUndefined()
  expect(route('#/templatesx')).toBeUndefined()
})

it('the motion showcase has its own address', () => {
  const route = (hash: string) => showcaseRoute(readHashRoute(hash))
  expect(route('#/showcase/motion')).toEqual({})
  expect(route('#/showcase/motion/')).toEqual({})
  expect(route('#/showcase/motion/vertical-video')).toEqual({ key: 'vertical-video' })
  expect(route('#/showcase')).toBeUndefined()
  expect(route('#/showcase/motionx')).toBeUndefined()
  expect(route('#/templates')).toBeUndefined()
  expect(route('#/home')).toBeUndefined()
})

it('the music library lives at #/music-lib', () => {
  expect(MUSIC_LIBRARY_ROUTE).toBe('#/music-lib')
  const route = readHashRoute(MUSIC_LIBRARY_ROUTE)
  expect(route).toBe('music-lib')
  expect(templateRoute(route)).toBeUndefined()
  expect(showcaseRoute(route)).toBeUndefined()
  // with its view parameters (docs/spec/music-library.md, Links), read from the raw hash
  expect(musicLibraryParams(MUSIC_LIBRARY_ROUTE)).toBe('')
  expect(musicLibraryParams('#/music-lib?q=a+%26+b&sort=name')).toBe('q=a+%26+b&sort=name')
  expect(musicLibraryParams('#music-lib')).toBe('')
  expect(musicLibraryParams('#/music-libx')).toBeUndefined()
  // the former route is no library (no redirect)
  expect(musicLibraryParams('#/music-library')).toBeUndefined()
  expect(musicLibraryParams('#/home')).toBeUndefined()
  expect(musicLibraryParams('')).toBeUndefined()
})
