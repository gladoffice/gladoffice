// SPDX-License-Identifier: MIT
// docs/spec/architecture.md, Templates: a build loads templates as files, from the
// template site or from its own templates/ folder.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadTemplate, pictureUrl } from './index'
import { pictureSite } from '../scripts/picture-sites.mjs'

const site = 'https://tmpl.example.test/'
const template = {
  id: 'poster-x',
  pages: [{ id: 'p', elements: [{ id: 'a', type: 'image', src: 'asset:sea view.webp' }] }],
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('template site', () => {
  it('loads a template and its pictures from the template site', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const fetch = vi.fn(async () => new Response(JSON.stringify(template)))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`${site}poster-x.json`)
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe(`${site}img/sea%20view.webp`)
  })

  it("loads a template and its pictures from the build's own templates folder", async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'templates/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.test/app/editor.html' })
    const fetch = vi.fn(async () => new Response(JSON.stringify(template)))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
      'https://gladoffice.test/app/templates/poster-x.json',
    )
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe('https://gladoffice.test/app/templates/img/sea%20view.webp')
  })

  it("loads a template's pictures from the picture site", async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(template))),
    )
    const loaded = await loadTemplate('poster-x')
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe('https://img0.example.test/sea%20view.webp')
    // a later site, listed after the first, serves the pictures its name gives it
    vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/,https://img1.example.test/')
    expect(pictureUrl('img1-dune.webp')).toBe('https://img1.example.test/img1-dune.webp')
    expect(pictureUrl('dune.webp')).toBe('https://img0.example.test/dune.webp')
    // a picture whose site the build does not list has no URL
    vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/')
    expect(() => pictureUrl('img1-dune.webp')).toThrow('picture site 1')
  })

  it('says which template the template site could not serve', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    await expect(loadTemplate('gone')).rejects.toThrow('Template gone: HTTP 404')
  })
})

it('loads category metadata and search data from the configured template files', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadCategory, loadSearchResources } = await import('./index')
  const fetch = vi.fn(
    async (url: URL) =>
      new Response(
        JSON.stringify(
          url.pathname.includes('/catalog/')
            ? [{ id: 'category-fixture', category: 'fixture' }]
            : { extras: { 'category-fixture': { x: 'Search me' } } },
        ),
      ),
  )
  vi.stubGlobal('fetch', fetch)
  expect((await loadCategory('fixture'))[0]?.id).toBe('category-fixture')
  expect((await loadSearchResources('fixture')).extras?.['category-fixture']?.x).toBe('Search me')
  // the lexicon is not part of a category's search data: it comes per language
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    `${site}catalog/fixture.json`,
    `${site}search/fixture.json`,
  ])
})

it('a lexicon shard is fetched once per language, none for English', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadLexicon } = await import('./index')
  const fetch = vi.fn(async (_url: URL) => new Response('{"poster":["ポスター"]}'))
  vi.stubGlobal('fetch', fetch)
  expect(await loadLexicon('ja')).toEqual({ poster: ['ポスター'] })
  await loadLexicon('ja')
  expect(await loadLexicon('en')).toEqual({})
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([`${site}search/lexicon.ja.json`])
})

it('look names come in the reader language, English where it has none', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadLookNames } = await import('./index')
  const files: Record<string, object> = {
    'looks.en.json': { 'full-bleed': 'Full bleed', 'still-life': 'Still life' },
    'looks.fr.json': { 'full-bleed': 'Pleine page' },
  }
  const fetch = vi.fn(async (url: URL) => {
    const file = files[url.pathname.split('/').pop()!]
    return file ? new Response(JSON.stringify(file)) : new Response('', { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  expect(await loadLookNames('fr')).toEqual({
    'full-bleed': 'Pleine page',
    'still-life': 'Still life',
  })
  expect(await loadLookNames('xx')).toEqual({
    'full-bleed': 'Full bleed',
    'still-life': 'Still life',
  })
})

it('retries a category file after a failed request', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadCategory } = await import('./index')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response('[{"id":"retry-fixture"}]'))
  vi.stubGlobal('fetch', fetch)
  await expect(loadCategory('retry-fixture')).rejects.toThrow('HTTP 503')
  expect((await loadCategory('retry-fixture'))[0]?.id).toBe('retry-fixture')
})

it("names in a reader language come from the category's names file", async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadNames } = await import('./index')
  const fetch = vi.fn(async (_url: URL) => new Response('{"poster-x":"Cartel"}'))
  vi.stubGlobal('fetch', fetch)
  expect(await loadNames('poster', 'es')).toEqual({ 'poster-x': 'Cartel' })
  // French names are in the metadata: nothing to fetch
  expect(await loadNames('poster', 'fr')).toEqual({})
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([`${site}catalog/poster.es.json`])
})

it("a picture's thumbnail is served beside it", () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  expect(pictureUrl('sea view.webp', { thumb: true })).toBe(`${site}img/thumb/sea%20view.webp`)
  vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/,https://img1.example.test/')
  expect(pictureUrl('ink-wash--still.webp', { thumb: true })).toBe(
    'https://img0.example.test/thumb/ink-wash--still.webp',
  )
  expect(pictureUrl('img1-dune.webp', { thumb: true })).toBe(
    'https://img1.example.test/thumb/img1-dune.webp',
  )
  expect(pictureUrl('ink-wash--still.webp')).toBe('https://img0.example.test/ink-wash--still.webp')
})

it("a picture's name gives its picture site", () => {
  expect(pictureSite('sea.webp')).toBe(0)
  expect(pictureSite('img0-sea.webp')).toBe(0)
  expect(pictureSite('image-sea.webp')).toBe(0)
  expect(pictureSite('img1-sea.webp')).toBe(1)
  expect(pictureSite('img12-sea.webp')).toBe(12)
  expect(pictureSite('img01-sea.webp')).toBe(0)
})

it("loads a category's layout features from the template files", async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadLayoutFeatures } = await import('./index')
  const fetch = vi.fn(async (_url: URL) => new Response('{"poster-x":[4.5,81.3,1,0.356,0.4,0.25]}'))
  vi.stubGlobal('fetch', fetch)
  const expected = {
    'poster-x': {
      density: 4.5,
      textDensity: 81.3,
      align: 'center',
      whitespace: 0.356,
      grid: 0.4,
      pictureShare: 0.25,
    },
  }
  expect(await loadLayoutFeatures('poster')).toEqual(expected)
  expect(await loadLayoutFeatures('poster')).toEqual(expected)
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([`${site}layout/poster.json`])
})

it('picture URLs resolve in dev servers', async () => {
  // no template files and no picture site: the package's own pictures and thumbnails
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', '')
  vi.stubEnv('GLADOFFICE_IMAGES_URL', '')
  const { existsSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  for (const [name, thumb] of [
    ['woodcut--still.webp', false],
    ['woodcut--still.webp', true],
    ['woodcut--person.webp', true],
  ] as const) {
    const url = pictureUrl(name, { thumb })
    expect(url).toMatch(thumb ? /\/assets\/img\/thumb\/woodcut--/ : /\/assets\/img\/woodcut--/)
    expect(existsSync(fileURLToPath(url))).toBe(true)
  }
})
