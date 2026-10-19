// SPDX-License-Identifier: MIT
// docs/spec/architecture.md, Templates: a build loads templates as files, from the
// template site or from its own templates/ folder.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadTemplate } from './index'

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

it('style names come in the reader language, English where it has none', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadStyleNames } = await import('./index')
  const files: Record<string, object> = {
    'styles.en.json': { doodle: 'Doodle', collage: 'Collage' },
    'styles.fr.json': { doodle: 'Gribouillis' },
  }
  const fetch = vi.fn(async (url: URL) => {
    const file = files[url.pathname.split('/').pop()!]
    return file ? new Response(JSON.stringify(file)) : new Response('', { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  expect(await loadStyleNames('fr')).toEqual({ doodle: 'Gribouillis', collage: 'Collage' })
  expect(await loadStyleNames('xx')).toEqual({ doodle: 'Doodle', collage: 'Collage' })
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
