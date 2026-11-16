// SPDX-License-Identifier: Apache-2.0
// `vite dev` and `vite preview` send /new links to the app's hash route
// (docs/spec/shell.md, New links); Cloudflare Pages does the same from `_redirects`.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { newLinkLocation } from '../config/new-links'

it('the dev and preview servers redirect /new links', () => {
  expect(newLinkLocation('/new/doc')).toBe('/#/new/doc')
  expect(newLinkLocation('/New/XLSX')).toBe('/#/new/XLSX')
  expect(newLinkLocation('/new/')).toBe('/')
  expect(newLinkLocation('/new')).toBe('/')
  for (const path of ['/', '/newsletter', '/assets/new/doc.js', '/about'])
    expect(newLinkLocation(path), path).toBeUndefined()
})

it("the dev and preview servers keep a new link's query", () => {
  // docs/spec/shell.md, Deep links: /new?template=<id> is the app's address with the query
  expect(newLinkLocation('/new', '?template=poster-a&lang=fr')).toBe('/?template=poster-a&lang=fr')
  expect(newLinkLocation('/new/doc', '?lang=de')).toBe('/?lang=de#/new/doc')
})

it('the dev and preview servers redirect /viewers', () => {
  expect(newLinkLocation('/viewers')).toBe('/#/viewers')
  expect(newLinkLocation('/viewers', '?lang=fr')).toBe('/?lang=fr#/viewers')
  for (const path of ['/viewers/', '/viewers/x', '/convert', '/convert/manifest.json'])
    expect(newLinkLocation(path), path).toBeUndefined()
})

it('/viewers redirects to its hash route with the query, /convert does not', () => {
  // docs/spec/shell.md, Batch convert page: /convert is the Knowledge site's conversions index
  const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
  expect(rules).toMatch(/^\/viewers \/#\/viewers 302$/m)
  expect(rules).not.toMatch(/^\/convert/m)
})

it('the shipped _redirects sends /new links to the hash route', () => {
  const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
  expect(rules).toEqual(['/new/* /#/new/:splat 302', '/new / 302', '/viewers /#/viewers 302'])
})
