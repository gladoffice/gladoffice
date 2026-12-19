// SPDX-License-Identifier: MIT
// docs/spec/architecture.md, Templates: a build loads templates as files, from the
// template site or from its own templates/ folder.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadTemplate, motionPreview, pictureUrl, templateLibrary } from './index'
import { NEW_PICTURE_SITE, newPictureName, pictureSite } from '../scripts/picture-sites.mjs'
import { templateShardFile } from '../scripts/shards.mjs'

const site = 'https://tmpl.example.test/'
const template = {
  id: 'poster-x',
  pages: [{ id: 'p', elements: [{ id: 'a', type: 'image', src: 'asset:sea view.webp' }] }],
}
/** poster-x's shard as the build writes it (architecture.md, Templates, Template shards) */
const shard = () => JSON.stringify({ 'poster-x': template, 'other-y': { id: 'other-y' } })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('template site', () => {
  // architecture.md, Templates, Motion previews
  it("a motion preview is a video template's poster and clip, beside the template files in every build mode", () => {
    const film = { id: 'mobile-video-a b', category: 'mobile-video' }
    // a build without the motion pack asks for nothing (no 404 a card)
    expect(motionPreview(film)).toBeUndefined()
    vi.stubEnv('GLADOFFICE_MOTION', 'on')
    // a dev server or unit test: the package's own folder
    const own = motionPreview(film)!
    expect(own.poster).toMatch(/\/packages\/templates\/assets\/motion\/mobile-video-a%20b\.webp$/)
    expect(own.clip).toMatch(/\/assets\/motion\/mobile-video-a%20b\.mp4$/)
    // the template site
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    expect(motionPreview({ id: 'video-x', category: 'video' })).toEqual({
      poster: `${site}motion/video-x.webp`,
      clip: `${site}motion/video-x.mp4`,
    })
    // the build's own templates folder, picture sites or not
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'templates/')
    vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.test/app/' })
    expect(motionPreview({ id: 'social-story-x', category: 'social-story' })?.poster).toBe(
      'https://gladoffice.test/app/templates/motion/social-story-x.webp',
    )
    // only the categories that open as a video, and the library hands it to the cards
    expect(motionPreview({ id: 'poster-x', category: 'poster' })).toBeUndefined()
    expect(motionPreview({ id: 'app-x', category: 'mobile-app' })).toBeUndefined()
    expect(templateLibrary.motion).toBe(motionPreview)
  })

  it('loads a template and its pictures from the template site', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const fetch = vi.fn(async () => new Response(shard()))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`${site}template/741.json`)
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe(`${site}img/sea%20view.webp`)
  })

  it("loads a template and its pictures from the build's own templates folder", async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'templates/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.test/app/editor.html' })
    const fetch = vi.fn(async () => new Response(shard()))
    vi.stubGlobal('fetch', fetch)
    const loaded = await loadTemplate('poster-x')
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(
      'https://gladoffice.test/app/templates/template/741.json',
    )
    const image = loaded.pages[0]!.elements[0] as { src: string }
    expect(image.src).toBe('https://gladoffice.test/app/templates/img/sea%20view.webp')
  })

  it("loads a template's pictures from the picture site", async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    vi.stubEnv('GLADOFFICE_IMAGES_URL', 'https://img0.example.test/')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(shard())),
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

  it('loads a template from its shard on the template site', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const fetch = vi.fn(async () => new Response(shard()))
    vi.stubGlobal('fetch', fetch)
    const first = await loadTemplate('poster-x')
    // every open fetches the shard again and gets its own copy, never another open's
    const second = await loadTemplate('poster-x')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(String((fetch.mock.calls[1] as unknown[])[0])).toBe(
      `${site}${templateShardFile('poster-x')}`,
    )
    expect(second).not.toBe(first)
    expect(second.id).toBe('poster-x')
    // a shard without the id: the template is not on the site
    await expect(loadTemplate('gone')).rejects.toThrow('Template gone: not on the template site')
  })

  it('asks the network again for a shard a cache kept from before the template was published', async () => {
    // the service worker answers a shard from its cache first (stale-while-revalidate); a
    // URL with a query passes it
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const fetch = vi.fn(async (url: URL | string) =>
      String(url).includes('?')
        ? new Response(shard())
        : new Response(JSON.stringify({ 'other-y': { id: 'other-y' } })),
    )
    vi.stubGlobal('fetch', fetch)
    expect((await loadTemplate('poster-x')).id).toBe('poster-x')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(String((fetch.mock.calls[1] as unknown[])[0])).toMatch(
      new RegExp(`^${site}${templateShardFile('poster-x')}\\?fresh=\\d+$`),
    )
  })

  it('reads the picture index from the folder its head names, and a stale head once more past the caches', async () => {
    // a head and a shard cached in different releases never mix (architecture.md, Templates)
    vi.resetModules()
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const head = (rev: string) =>
      JSON.stringify({ subjects: [], styles: [], shard: [], shards: ['a'], rev })
    const fetch = vi.fn(async (url: URL | string) => {
      const at = String(url)
      if (at.startsWith(`${site}library/index.json?fresh=`)) return new Response(head('new'))
      if (at === `${site}library/index.json`) return new Response(head('old'))
      // the site no longer has the folder the cached head names
      if (at === `${site}library/new/a.json`) return new Response('[]')
      return new Response('', { status: 404 })
    })
    vi.stubGlobal('fetch', fetch)
    const { picturesFor } = await import('./picture-library')
    await expect(picturesFor([])).rejects.toThrow('library/old/a.json: HTTP 404')
    expect((await picturesFor([])).size).toBe(0)
    expect(fetch.mock.calls.map((call) => String((call as unknown[])[0]))).toEqual([
      `${site}library/index.json`,
      `${site}library/old/a.json`,
      expect.stringMatching(new RegExp(`^${site}library/index\\.json\\?fresh=\\d+$`)),
      `${site}library/new/a.json`,
    ])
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

it('a numbered lexicon shard is fetched once, and none of a language without shards', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { loadLexicon } = await import('./index')
  const fetch = vi.fn(async (_url: URL) => new Response('{"poster":["ポスター"]}'))
  vi.stubGlobal('fetch', fetch)
  expect(await loadLexicon('ja', 0)).toEqual({ poster: ['ポスター'] })
  await loadLexicon('ja', 0)
  expect(await loadLexicon('xx', 0)).toEqual({})
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([`${site}search/lexicon.ja.0.json`])
})

it('queries load only their numbered lexicon shards and reuse them', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
  const { readFileSync } = await import('node:fs')
  const { searchCatalog } = await import('@gladoffice/artboard/template-search')
  const { lexiconBuckets } = await import('@gladoffice/artboard/search/expand')
  const { loadLexicon, LEXICON_SHARDS } = await import('./index')
  const count = LEXICON_SHARDS.th
  expect(count).toBeGreaterThan(1)
  // a Thai word made of dictionary words also needs its parts' shards, so each shard's
  // term is one that needs that shard alone
  const alone = (word: string, n: number) => {
    const buckets = lexiconBuckets(word, ['th'], LEXICON_SHARDS)
    return buckets.length === 1 && buckets[0]!.n === n
  }
  const terms = Array.from({ length: count }, (_, n) => {
    const table = JSON.parse(
      readFileSync(new URL(`./search/lexicon.th.${n}.json`, import.meta.url), 'utf8'),
    ) as Record<string, string[]>
    return Object.entries(table).flatMap(([concept, words]) =>
      words
        .filter((word) => /^[฀-๿]+$/.test(word) && alone(word, n))
        .map((word) => ({ concept, word })),
    )[0]!
  })
  const metas = terms.map(({ concept }, i) => ({
    id: `thai-${i}`,
    name: concept,
    tags: [concept],
    category: 'poster',
    width: 1,
    height: 1,
    palette: [],
  }))
  const library = {
    index: metas,
    loadCategory: async () => metas,
    lexiconShards: LEXICON_SHARDS,
    loadLexicon,
  }
  const fetch = vi.fn(
    async (url: URL) =>
      new Response(readFileSync(new URL(`.${url.pathname}`, import.meta.url), 'utf8')),
  )
  vi.stubGlobal('fetch', fetch)
  for (let n = 0; n < count; n++) {
    expect(await searchCatalog(library, terms[n].word, 'th')).toContain(`thai-${n}`)
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(
      Array.from({ length: n + 1 }, (_, i) => `${site}search/lexicon.th.${i}.json`),
    )
  }
  await searchCatalog(library, terms[0].word, 'th')
  expect(fetch).toHaveBeenCalledTimes(count)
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

it('the picture tools name new pictures for the open picture site', () => {
  // docs/spec/architecture.md, Pictures site: new pictures and their thumbnails go to img2
  expect(NEW_PICTURE_SITE).toBe(2)
  expect(newPictureName('sea.webp')).toBe('img2-sea.webp')
  expect(newPictureName('img1-sea.webp')).toBe('img2-sea.webp')
  expect(newPictureName('img2-sea.webp')).toBe('img2-sea.webp')
  expect(newPictureName('img3-sea.webp')).toBe('img3-sea.webp')
  expect(newPictureName('image-sea.webp')).toBe('img2-image-sea.webp')
  expect(pictureSite(newPictureName('typical-a.webp'))).toBe(NEW_PICTURE_SITE)
})

it('every picture site holds at most 20,000 files', async () => {
  // docs/spec/architecture.md, Pictures site: a Cloudflare Pages project per site, each
  // its pictures, their thumbnails and _headers
  const { readdirSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const dir = fileURLToPath(new URL('../assets/img/', import.meta.url))
  const files = (path: string) =>
    readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  const counts: number[] = []
  for (const name of [...files(dir), ...files(`${dir}thumb`)])
    counts[pictureSite(name)] = (counts[pictureSite(name)] ?? 1) + 1
  expect(counts.length).toBeGreaterThan(0)
  counts.forEach((count, site) => expect(count, `img${site}`).toBeLessThanOrEqual(20_000))
})

it('img0 takes no new pictures, and every picture site stays under 20,000 files', async () => {
  // docs/spec/architecture.md, Pictures site: counted from the manifest (in git), so the check
  // runs without the pictures: each record is a file, and a style picture's thumbnail another
  const { readFileSync } = await import('node:fs')
  const manifest = JSON.parse(
    readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'),
  ) as { assets: Record<string, { origin?: string; thumb?: unknown }> }
  const counts: number[] = []
  let img0Pictures = 0
  let img0StylePictures = 0
  for (const [name, record] of Object.entries(manifest.assets)) {
    const site = pictureSite(name)
    counts[site] = (counts[site] ?? 1) + (record.thumb ? 2 : 1)
    if (site === 0 && record.origin !== 'stylepick') img0Pictures++
    if (site === 0 && record.origin === 'stylepick') img0StylePictures++
  }
  // img0 was closed on 2026-11-19 at 14,386 pictures besides the style pictures, and to style
  // pictures on 2026-11-22 at 2,610 (they go to the open site since); it may shrink
  expect(img0Pictures).toBeLessThanOrEqual(14_386)
  expect(img0StylePictures).toBeLessThanOrEqual(2_610)
  counts.forEach((count, site) => {
    expect(count, `img${site}`).toBeLessThanOrEqual(20_000)
    if (count >= 18_000 && site >= NEW_PICTURE_SITE)
      console.warn(`img${site} has ${count} files, 90 % of 20,000: open img${site + 1}`)
  })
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

describe('template download quiet limit', () => {
  it('a template that sends no headers times out and opens on retry', async () => {
    vi.useFakeTimers()
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    let signal: AbortSignal | undefined
    const fetch = vi.fn((_url: URL, options: RequestInit) => {
      signal = options.signal as AbortSignal
      return new Promise<Response>((_resolve, reject) =>
        signal!.addEventListener('abort', () => reject(signal!.reason)),
      )
    })
    vi.stubGlobal('fetch', fetch)
    const first = expect(loadTemplate('poster-x')).rejects.toThrow(/connection/i)
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    expect(signal?.aborted).toBe(true)
    fetch.mockImplementationOnce(async () => new Response(shard()))
    expect((await loadTemplate('poster-x')).id).toBe('poster-x')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a template body that stops sending bytes times out and cancels its reader', async () => {
    vi.useFakeTimers()
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"poster-x":{"id":'))
      },
      cancel,
    })
    let signal: AbortSignal | undefined
    vi.stubGlobal('fetch', async (_url: URL, options: RequestInit) => {
      signal = options.signal as AbortSignal
      return new Response(body)
    })
    const first = expect(loadTemplate('poster-x')).rejects.toThrow(/connection/i)
    await vi.advanceTimersByTimeAsync(30_000)
    await first
    expect(cancel).toHaveBeenCalledOnce()
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('template bytes restart the quiet limit', async () => {
    vi.useFakeTimers()
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    let controller: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value
      },
    })
    vi.stubGlobal('fetch', async () => new Response(body))
    const pending = loadTemplate('poster-x')
    await vi.advanceTimersByTimeAsync(29_000)
    controller!.enqueue(new TextEncoder().encode('{"poster-x":{"id":"poster-x",'))
    await vi.advanceTimersByTimeAsync(29_000)
    controller!.enqueue(new TextEncoder().encode('"pages":[]}}'))
    controller!.close()
    expect((await pending).id).toBe('poster-x')
    expect(vi.getTimerCount()).toBe(0)
  })
})
