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

it('the shipped _redirects sends /new links to the hash route', () => {
  const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
  expect(rules).toEqual(['/new/* /#/new/:splat 302', '/new / 302'])
})
