// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { searchCatalog } from '@gladoffice/artboard/template-search'
import { buildSearchIndexFiles } from '../scripts/search-index.mjs'
import { CATEGORY_SYNONYMS } from './category-synonyms'
import { templateLibrary, loadSearchIndex, loadTranslatedTags, TEMPLATE_INDEX } from './index'

const src = fileURLToPath(new URL('.', import.meta.url))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('a checkout searches its text without fetching an index', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  expect(templateLibrary.loadSearchIndex).toBeUndefined()
  expect(await loadSearchIndex('poster')).toBeUndefined()
  expect(await searchCatalog(templateLibrary, 'birthday', 'en', ['poster'])).not.toHaveLength(0)
  expect(fetch).not.toHaveBeenCalled()
}, 120_000)

it('the built index answers in the ranked gallery’s order without loading text', async () => {
  const category = 'poster'
  const catalog = { ...templateLibrary, loadLexicon: undefined }
  const textOnly = { ...catalog, loadSearchIndex: undefined }
  const text = vi.fn(templateLibrary.loadSearchResources!)
  const files = buildSearchIndexFiles(src, { categories: [category] })
  const library = {
    ...catalog,
    loadSearchResources: text,
    loadSearchIndex: async (id: string) => ({
      index: gunzipSync(files.get(id + '.idx')!),
      cjk: async () => gunzipSync(files.get(id + '.cjk')!),
      fileIds: TEMPLATE_INDEX.filter((m) => m.category === id).map((m) => m.id),
      categoryTerms: CATEGORY_SYNONYMS,
    }),
  }
  for (const q of ['poster', 'pos', 'birthday', '海报', 'invitación', 'weding']) {
    const expected = await searchCatalog(textOnly, q, 'en', [category])
    expect(expected.length, q).toBeGreaterThan(0)
    expect(await searchCatalog(library, q, 'en', [category]), q).toEqual(expected)
  }
  expect(text).not.toHaveBeenCalled()
}, 120_000)

it('retries failed index downloads and shares each successful inflated file', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'https://tmpl.example.test/')
  const files = buildSearchIndexFiles(src, { categories: ['card'] })
  const read = (kind: string) => files.get('card.' + kind)!
  const fetch = vi
    .fn<(url: URL) => Promise<Response>>()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response(read('idx')))
    .mockResolvedValueOnce(new Response('broken gzip'))
    .mockResolvedValueOnce(new Response(read('cjk')))
  vi.stubGlobal('fetch', fetch)
  await expect(loadSearchIndex('card')).rejects.toThrow('503')
  const [first, second] = await Promise.all([loadSearchIndex('card'), loadSearchIndex('card')])
  expect(first).toBeDefined()
  expect(first).toBe(second)
  expect(Buffer.from(first!.index).equals(gunzipSync(read('idx')))).toBe(true)
  await expect(first!.cjk()).rejects.toThrow()
  const cjk = await second!.cjk()
  expect(await first!.cjk()).toBe(cjk)
  expect(Buffer.from(cjk).equals(gunzipSync(read('cjk')))).toBe(true)
  expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual([
    '/search/card.idx',
    '/search/card.idx',
    '/search/card.cjk',
    '/search/card.cjk',
  ])
})

it('the tag filter reads each category’s translated tags from its tags file, the search text only without one', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'https://tmpl.example.test/')
  const text = readFileSync(`${src}search/card.json`, 'utf8')
  const extras = (JSON.parse(text) as { extras?: Record<string, { t?: string[] }> }).extras ?? {}
  const expected = Object.fromEntries(
    Object.entries(extras).flatMap(([id, extra]) => (extra.t ? [[id, extra.t]] : [])),
  )
  expect(Object.keys(expected).length).toBeGreaterThan(0)
  const file = buildSearchIndexFiles(src, { categories: ['card'] }).get('card.tags.json')!
  expect(JSON.parse(file.toString())).toEqual(expected)
  const fetch = vi
    .fn<(url: URL) => Promise<Response>>()
    .mockResolvedValueOnce(new Response(file))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response(text))
  vi.stubGlobal('fetch', fetch)
  expect(await loadTranslatedTags('card')).toEqual(expected)
  // an older template site without the file: the search text's lists
  expect(await loadTranslatedTags('older')).toEqual(expected)
  expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual([
    '/search/card.tags.json',
    '/search/older.tags.json',
    '/search/older.json',
  ])
})
