// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import {
  chooseEditorTemplate,
  editor,
  fallbackFileApis,
  openEditorTemplateLibrary,
  previewEditorTemplate,
  repoRoot,
  useTemplate,
  homeCardName,
  webkitCannotEmulateOffline,
} from './helpers'
import { createServer, request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { lexiconBuckets } from '@gladoffice/artboard/search/expand'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeSummary } from '@gladoffice/templates/summary-core'

/** every category of the catalogue (packages/templates/src/index.json) */
const categories = [
  ...new Set(
    decodeSummary(
      JSON.parse(readFileSync(join(repoRoot, 'packages/templates/src/index.json'), 'utf8')),
    ).map((m) => m.category),
  ),
].sort()

const lexiconShards = JSON.parse(
  readFileSync(join(repoRoot, 'packages/templates/src/lexicon-shards.json'), 'utf8'),
) as Record<string, number>
// the buckets the gallery's search asks for (catalogSearch.ts): the query's own and, in Thai,
// those of its dictionary words (docs/spec/libraries.md)
const lexiconPaths = (query: string, langs: string[]) =>
  lexiconBuckets(query, langs, lexiconShards)
    .map(({ lang, n }) => `/search/lexicon.${lang}.${n}.json`)
    .sort()
// the English UI's own shard comes with every query (searchCatalog, catalogSearch.ts)
const uiPaths = (query: string) => lexiconPaths(query, ['en'])
const hanPaths = [...lexiconPaths('海报', ['ja', 'ko', 'zh-TW', 'zh']), ...uiPaths('海报')].sort()

const categoryPaths = (page: Page) => {
  const paths = new Set<string>()
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    // the template catalogue's files only: the music library has a catalog.json of its own
    // (templates/music/catalog.json), which Home loads while idle (HomeMusic)
    if (pathname.includes('/music/')) return
    const match = pathname.match(/\/(?:catalog|search)(?:\/[^/]+)?\.(?:json|idx|cjk)$/)
    if (match) paths.add(match[0])
  })
  return paths
}
const gallery = (page: Page) => page.locator('#template-gallery')
async function openCategory(page: Page, name = 'Poster') {
  await page.locator('.templates-section').getByRole('link', { name, exact: true }).click()
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
}
async function searchPosters(page: Page) {
  await gallery(page).getByPlaceholder('Search by name, tag or style').fill('海报')
  await expect(gallery(page).getByTestId('template-count')).not.toHaveText('Searching…')
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Home loads shelf candidates without category catalogues', async ({ page }) => {
  const paths = categoryPaths(page)
  await page.goto('/')
  await expect(
    page.locator('.templates-section').getByTestId('template-card').first(),
  ).toBeVisible()
  await page.locator('#template-search').focus()
  await expect(page.locator('.create-slot:has(.create-card.slides) .card-templates')).toContainText(
    /\d/,
  )
  expect([...paths]).toEqual([])
})

test('a category gallery searches and opens a template without other categories', async ({
  page,
}) => {
  const paths = categoryPaths(page)
  await page.goto('/')
  await openCategory(page)
  expect([...paths]).toEqual(['/catalog/poster.json'])
  await searchPosters(page)
  // a Chinese query under the English UI: the shards of the Han-script languages and the UI's
  expect([...paths].sort()).toEqual([
    '/catalog/poster.json',
    ...hanPaths,
    '/search/poster.cjk',
    '/search/poster.idx',
  ])
  await useTemplate(gallery(page).getByTestId('template-card').first())
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await expect(frame.locator('.artboard-page-shell').first()).toBeVisible()
  // a template never names the document (shell.md, Names never come from a template)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('Untitled design')
})

test('Thai gallery search loads only the required numbered shards', async ({ page }) => {
  const paths = categoryPaths(page)
  await page.goto('/')
  await openCategory(page, 'Invitation')
  await gallery(page).getByPlaceholder('Search by name, tag or style').fill('วันเกิด')
  await expect(gallery(page).getByTestId('template-count')).not.toHaveText('Searching…')
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
  // "birthday": its own bucket and those of "day" and "birth", never all of Thai's
  const needed = lexiconPaths('วันเกิด', ['th'])
  expect(needed).toHaveLength(3)
  expect(lexiconShards.th).toBeGreaterThan(needed.length)
  expect([...paths].sort()).toEqual(
    ['/catalog/invitation.json', ...needed, ...uiPaths('วันเกิด'), '/search/invitation.idx'].sort(),
  )
  await useTemplate(gallery(page).getByTestId('template-card').first())
  await expect(
    page
      .frameLocator('iframe[data-editor-kind="design"]')
      .last()
      .locator('.artboard-page-shell')
      .first(),
  ).toBeVisible()
})

test("a search in All fetches each category's own index file and no combined file", async ({
  page,
}) => {
  const paths = categoryPaths(page)
  await page.goto('/')
  await page.locator('#template-search').fill('birthday')
  expect([...paths]).toEqual([])
  await page.locator('#template-search').press('Enter')
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible({ timeout: 60_000 })
  await expect(gallery(page).getByTestId('template-count')).toContainText(/\d+ templates/)
  const latin = [
    ...categories.flatMap((c) => [`/catalog/${c}.json`, `/search/${c}.idx`]),
    ...uiPaths('birthday'),
  ]
  expect([...paths].sort()).toEqual([...latin].sort())
  await searchPosters(page)
  const han = new Set([...latin, ...hanPaths, ...categories.map((c) => `/search/${c}.cjk`)])
  await expect.poll(() => [...paths].sort()).toEqual([...han].sort())
  await useTemplate(gallery(page).getByTestId('template-card').first())
  await expect(
    page
      .frameLocator('iframe[data-editor-kind="design"]')
      .last()
      .locator('.artboard-page-shell')
      .first(),
  ).toBeVisible()
})

test('editor template libraries load only their category scope', async ({ page }) => {
  const paths = categoryPaths(page)
  await page.goto('/')
  await page.locator('.create-card.web').click()
  const frame = await editor(page, 'design')
  const library = await openEditorTemplateLibrary(frame)
  const nav = library.locator('[data-gallery-frame] aside nav')
  await expect(nav.locator('.category-link').filter({ hasText: /^Website/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const cards = library.getByTestId('template-card')
  await expect(cards.first()).toBeVisible()
  expect([...paths]).toEqual(['/catalog/website.json'])
  await nav
    .locator('.category-link')
    .filter({ hasText: /^Mobile App/ })
    .click()
  await library.locator('[data-gallery-search]').fill('app')
  await expect(library.getByTestId('template-count')).not.toHaveText('Searching…')
  await expect(cards.first()).toBeVisible()
  expect([...paths].sort()).toEqual(
    // an English word under the English UI needs only the English shard
    [
      '/catalog/mobile-app.json',
      '/catalog/website.json',
      ...uiPaths('app'),
      '/search/mobile-app.idx',
    ].sort(),
  )
  // an empty website takes the template whole
  await previewEditorTemplate(library)
  await chooseEditorTemplate(library, 'use')
  await expect(frame.locator('.artboard-page-shell').first()).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/dirty/)
})

test('a loaded category can be searched again offline', async ({
  page,
  baseURL,
  request,
  browserName,
}) => {
  // the app through a server of its own, stopped below to take its origin offline
  const server = createServer((incoming, outgoing) => {
    const upstream = httpRequest(
      new URL(incoming.url!, baseURL),
      { headers: incoming.headers },
      (response) => {
        outgoing.writeHead(response.statusCode!, response.headers)
        response.pipe(outgoing)
      },
    )
    upstream.on('error', () => {
      outgoing.writeHead(502)
      outgoing.end()
    })
    incoming.pipe(upstream)
  })
  await new Promise<void>((resolve) =>
    server.listen(Number(process.env.GLADOFFICE_TEST_PROXY_PORT ?? 0), '127.0.0.1', resolve),
  )
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const stop = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
      server.closeAllConnections()
    })
  try {
    await page.goto(origin)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          }),
        )
    })
    // the code the page fetches from here on, all through the worker; a request started
    // before the worker took control (the idle prefetch) may still finish later, past it
    const code = new Set<string>()
    const controlled = new WeakSet<object>()
    page.on('request', (request) => controlled.add(request))
    page.on('requestfinished', (request) => {
      if (controlled.has(request) && /\/assets\/[^/]+\.js$/.test(new URL(request.url()).pathname))
        code.add(request.url())
    })
    await openCategory(page)
    await searchPosters(page)
    const count = await gallery(page).getByTestId('template-count').textContent()
    await expect
      .poll(() =>
        page.evaluate(
          async (lexiconFiles) => {
            const cache = await caches.open('gladoffice-templates')
            const paths = (await cache.keys()).map((r) => new URL(r.url).pathname)
            return (
              paths.some((p) => p.endsWith('/catalog/poster.json')) &&
              paths.some((p) => p.endsWith('/search/poster.idx')) &&
              paths.some((p) => p.endsWith('/search/poster.cjk')) &&
              lexiconFiles.every((file) => paths.some((p) => p.endsWith(file)))
            )
          },
          lexiconPaths('海报', ['zh']),
        ),
      )
      .toBe(true)
    // the gallery's own code may still be on its way (WebKit fetches the cards' renderer
    // late): the category is loaded once nothing is in flight and the worker kept it
    await page.waitForLoadState('networkidle')
    await expect
      .poll(() =>
        page.evaluate(
          async (urls) => (await Promise.all(urls.map((url) => caches.match(url)))).every(Boolean),
          [...code],
        ),
      )
      .toBe(true)
    if (webkitCannotEmulateOffline(browserName)) return
    await stop()
    await expect(request.get(origin, { timeout: 5000 })).rejects.toThrow()
    // the gallery has its own address: the reload reopens it on Poster, with the query
    await page.reload()
    await expect(page).toHaveURL(/#\/templates\?q=%E6%B5%B7%E6%8A%A5&category=poster/)
    await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
    await searchPosters(page)
    await expect(gallery(page).getByTestId('template-count')).toHaveText(count!)
  } finally {
    if (server.listening) await stop()
  }
})

test('a failed category load can be retried', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  const page = await context.newPage()
  try {
    await page.route('**/catalog/poster.json', (route) =>
      route.fulfill({ status: 503, body: 'Unavailable' }),
    )
    await page.goto('/')
    await page
      .locator('.templates-section')
      .getByRole('link', { name: 'Poster', exact: true })
      .click()
    await expect(gallery(page).getByRole('alert')).toContainText('Could not load template')
    await page.unroute('**/catalog/poster.json')
    await gallery(page).locator('[data-command="gallery.Retry"]').click()
    await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
  } finally {
    await context.close()
  }
})

for (const kind of ['slides', 'design'] as const) {
  test(`${kind} template search applies a template from its category`, async ({ page }) => {
    const paths = categoryPaths(page)
    await page.goto('/')
    await page
      .getByRole('link', {
        name: homeCardName(kind === 'slides' ? 'New Slides' : 'New Design'),
      })
      .click()
    const frame = await editor(page, kind)
    const library = await openEditorTemplateLibrary(frame)
    if (kind === 'design') {
      await library
        .locator('[data-gallery-frame] aside nav .category-link')
        .filter({ hasText: /^Poster/ })
        .click()
      await library.locator('[data-filter-button="size"]').click()
      await library.locator('[data-filter-panel="size"] [data-size="all"]').click()
    }
    await library
      .locator('[data-gallery-search]')
      .fill(kind === 'slides' ? 'annual report' : '海报')
    await expect(library.getByTestId('template-count')).not.toHaveText('Searching…')
    const card = library.getByTestId('template-card').first()
    await expect(card).toBeVisible()
    const searchPaths = [...paths].filter((path) => path.startsWith('/search/')).sort()
    expect(searchPaths).toEqual(
      kind === 'slides'
        ? [...uiPaths('annual report'), '/search/presentation.idx'].sort()
        : [...hanPaths, '/search/poster.cjk', '/search/poster.idx'],
    )
    if (kind === 'slides')
      expect([...paths].filter((path) => path.startsWith('/catalog/'))).toEqual([
        '/catalog/presentation.json',
      ])
    // a new document of empty placeholders takes the template whole
    await card.click()
    await chooseEditorTemplate(library, 'use')
    await expect(frame.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
    await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
  })
}
