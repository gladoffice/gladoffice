// SPDX-License-Identifier: Apache-2.0
// Shareable template links (docs/spec/shell.md, Home › Templates › Links).
import { expect, it } from 'vitest'
import {
  MUSIC_LIBRARY_ROUTE,
  musicLibraryParams,
  galleryRoute,
  readHashRoute,
  showcaseRoute,
  templateLinkRoute,
  templateRoute,
} from '../src/file-kind'

it('template routes name a template or the gallery', () => {
  const route = (hash: string) => templateRoute(readHashRoute(hash))
  expect(route('#/templates/accra-vinyl-listening-astra150')).toEqual({
    id: 'accra-vinyl-listening-astra150',
  })
  expect(route('#/templates')).toEqual({})
  expect(route('#/templates/')).toEqual({})
  expect(route('#/templates/a%20b')).toEqual({ id: 'a b' })
  expect(route('#/templates?category=poster')).toEqual({ category: 'poster' })
  expect(route(galleryRoute('social-post'))).toEqual({ category: 'social-post' })
  expect(route(galleryRoute())).toEqual({})
  // a preview's address, which Copy link gives too
  expect(templateLinkRoute('a b')).toBe('#/templates/a%20b')
  expect(route(templateLinkRoute('a b'))).toEqual({ id: 'a b' })
  expect(route('#/templates?other=1')).toEqual({})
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

it('the music library has its own address', () => {
  const route = readHashRoute(MUSIC_LIBRARY_ROUTE)
  expect(route).toBe('music-library')
  expect(templateRoute(route)).toBeUndefined()
  expect(showcaseRoute(route)).toBeUndefined()
  // with its view parameters (docs/spec/music-library.md, Links), read from the raw hash
  expect(musicLibraryParams(MUSIC_LIBRARY_ROUTE)).toBe('')
  expect(musicLibraryParams('#/music-library?q=a+%26+b&sort=name')).toBe('q=a+%26+b&sort=name')
  expect(musicLibraryParams('#music-library')).toBe('')
  expect(musicLibraryParams('#/music-libraryx')).toBeUndefined()
  expect(musicLibraryParams('#/home')).toBeUndefined()
  expect(musicLibraryParams('')).toBeUndefined()
})
