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

it('the dev and preview servers redirect /convert and /viewers', () => {
  expect(newLinkLocation('/convert')).toBe('/#/convert')
  expect(newLinkLocation('/convert', '?to=pdf&from=docx')).toBe('/?to=pdf&from=docx#/convert')
  expect(newLinkLocation('/viewers')).toBe('/#/viewers')
  expect(newLinkLocation('/viewers', '?lang=fr')).toBe('/?lang=fr#/viewers')
})

it('/convert and /viewers redirect to their hash routes with the query, /convert/ files do not', () => {
  // docs/spec/shell.md, Batch convert page: exact paths only; the converter lives under /convert/
  for (const path of [
    '/convert/',
    '/convert/manifest.json',
    '/convert/office.0123abcd/soffice.wasm',
    '/conversions',
    '/viewers/',
    '/viewers/x',
  ])
    expect(newLinkLocation(path), path).toBeUndefined()
  const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
  expect(rules).toMatch(/^\/convert \/#\/convert 302$/m)
  expect(rules).toMatch(/^\/viewers \/#\/viewers 302$/m)
  expect(rules).not.toMatch(/^\/convert\/?\*/m)
})

it('the shipped _redirects sends /new links to the hash route', () => {
  const rules = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
  expect(rules).toEqual([
    '/new/* /#/new/:splat 302',
    '/new / 302',
    '/convert /#/convert 302',
    '/viewers /#/viewers 302',
    // docs/spec/site-pages.md, Licences page: the licence files' names before 2026-12-19
    '/licenses/NOTICE /licenses/NOTICE.md 301',
    '/licenses/LICENSE-APACHE /licenses/LICENSE 301',
    '/licenses/LICENSE-UNICODE.txt /licenses/THIRD-PARTY-NOTICES.txt 301',
  ])
})
