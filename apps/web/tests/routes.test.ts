// SPDX-License-Identifier: Apache-2.0
// Shareable template links (docs/spec/shell.md, Home › Templates › Links).
import { expect, it } from 'vitest'
import { galleryRoute, readHashRoute, templateLinkRoute, templateRoute } from '../src/file-kind'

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
