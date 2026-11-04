// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { addStyleSite, splitStyleFiles } from '../add-styles-site.mjs'
import { siteFiles, styleProjectErrors, styleSiteHeaderErrors } from '../check-web-build.mjs'
import router, { projectForPath, upstreamUrl } from '../../workers/styles-router/index.js'

const APP = "/*\n  Content-Security-Policy: default-src 'self'\n  Cross-Origin-Embedder-Policy: require-corp\n"
const STYLES = "# The style site (hosting)\n/styles/*\n  ! Content-Security-Policy\n  ! Cross-Origin-Embedder-Policy\n  Content-Security-Policy: default-src 'self'\n"
const roots = []
const files = (prefix, count) => Array.from({ length: count }, (_, i) => ({ path: `${prefix}${i}.html`, size: 1 }))
const env = { ORIGIN_A: 'https://main.pages.dev', ORIGIN_B: 'https://styles2.pages.dev', LANGUAGES_B: ['fr', 'zh-TW'] }

function put(root, path, text = path) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'styles-split-'))
  roots.push(root)
  const dist = join(root, 'dist')
  const styles = join(root, 'dist-styles')
  const second = join(root, 'dist-styles2')
  const routerConfig = join(root, 'workers/styles-router/wrangler.toml')
  put(root, 'workers/styles-router/wrangler.toml', readFileSync(new URL('../../workers/styles-router/wrangler.toml', import.meta.url), 'utf8'))
  put(dist, 'index.html', 'app')
  put(dist, '_headers', APP)
  put(dist, 'sitemap-app.xml', '<urlset/>')
  for (const path of ['styles/index.html', 'styles/woodcut/index.html', 'styles/_astro/main.css', 'styles/hero/a.webp', '404.html']) put(styles, path)
  for (const lang of ['fr', 'zh-TW', 'de']) {
    put(styles, `styles/${lang}/index.html`)
    put(styles, `styles/${lang}/woodcut/index.html`)
    put(styles, `styles/${lang}/c/art/page/2/index.html`)
    put(styles, `sitemap-styles-${lang}.xml`, '<urlset/>')
  }
  put(styles, 'sitemap-styles-en.xml', '<urlset/>')
  put(styles, '_headers', STYLES)
  return { root, dist, styles, second, routerConfig, siteUrl: 'https://gladoffice.com/' }
}

function table(root) {
  const config = readFileSync(join(root, 'workers/styles-router/wrangler.generated.toml'), 'utf8')
  return JSON.parse(/^LANGUAGES_B = (\[.*\])$/m.exec(config)[1])
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

it('the split keeps every style file in exactly one project and every old URL reaches it', () => {
  const f = fixture()
  const source = siteFiles(f.styles)
  addStyleSite(f)
  const languagesB = table(f.root)
  expect(languagesB.length).toBeGreaterThan(0)
  for (const { path } of source.filter(({ path }) => path !== '_headers')) {
    const copies = [f.dist, f.second].filter((root) => siteFiles(root).some((file) => file.path === path))
    expect(copies, path).toHaveLength(1)
    const urls = [`/${path}`]
    if (path.endsWith('/index.html')) urls.push(`/${path.slice(0, -10)}`, `/${path.slice(0, -11)}`)
    for (const url of urls) {
      const project = projectForPath(url, languagesB)
      expect(project === 'B' ? f.second : f.dist, url).toBe(copies[0])
    }
    expect(readFileSync(join(copies[0], path), 'utf8')).toBe(readFileSync(join(f.styles, path), 'utf8'))
  }
  expect(styleProjectErrors(siteFiles(f.dist), siteFiles(f.second), languagesB)).toEqual([])
})

it('language file counts balance both projects with room below the host limit', () => {
  const main = files('assets/', 6)
  const source = [
    { path: '_headers', size: 1 },
    ...['en', 'fr', 'de', 'ja'].map((lang) => ({ path: `sitemap-styles-${lang}.xml`, size: 1 })),
    ...files('styles/', 3),
    ...files('styles/fr/', 12),
    ...files('styles/de/', 8),
    ...files('styles/ja/', 4),
  ]
  const split = splitStyleFiles(main, source)
  expect(split.languagesB).toEqual(['de', 'fr'])
  expect(split.first.length).toBeLessThanOrEqual(19_000)
  expect(split.second.length).toBeLessThanOrEqual(19_000)
  expect(Math.abs(split.first.length - split.second.length)).toBeLessThanOrEqual(8)
  expect(splitStyleFiles([...main].reverse(), [...source].reverse())).toMatchObject({ languagesB: split.languagesB })
})

it('an oversized split is refused before changing the output', () => {
  expect(() => splitStyleFiles(files('assets/', 19_001), [])).toThrow(/19,000.*reduc|reduc.*19,000/i)
  expect(() => splitStyleFiles([], [
    { path: 'sitemap-styles-fr.xml', size: 1 }, ...files('styles/fr/', 19_000),
  ])).toThrow(/19,000/)
  const f = fixture()
  put(f.dist, 'styles/stale.html', 'old')
  put(f.styles, 'styles/_font/font.css')
  expect(() => addStyleSite(f)).toThrow(/local-assets/)
  expect(readFileSync(join(f.dist, 'styles/stale.html'), 'utf8')).toBe('old')
})

it('both projects keep the style headers and all sitemaps stay in the first project', () => {
  const f = fixture()
  addStyleSite(f)
  for (const project of [f.dist, f.second]) expect(styleSiteHeaderErrors(readFileSync(join(project, '_headers'), 'utf8'), true)).toEqual([])
  const index = readFileSync(join(f.dist, 'sitemap.xml'), 'utf8')
  for (const lang of ['en', 'fr', 'zh-TW', 'de']) {
    expect(index).toContain(`https://gladoffice.com/sitemap-styles-${lang}.xml`)
    expect(readFileSync(join(f.dist, `sitemap-styles-${lang}.xml`), 'utf8')).toBe('<urlset/>')
  }
  expect(readdirSync(f.second)).toEqual(['_headers', 'styles'])
})

it('splitting again removes stale languages and regenerates the routing table', () => {
  const f = fixture()
  addStyleSite(f)
  const old = table(f.root)
  expect(old.length).toBeGreaterThan(0)
  for (const lang of ['fr', 'zh-TW', 'de']) {
    rmSync(join(f.styles, 'styles', lang), { recursive: true })
    rmSync(join(f.styles, `sitemap-styles-${lang}.xml`))
  }
  addStyleSite(f)
  expect(table(f.root)).toEqual([])
  expect(siteFiles(f.second).map(({ path }) => path)).toEqual(['_headers'])
  expect(siteFiles(f.dist).some(({ path }) => old.some((lang) => path.startsWith(`styles/${lang}/`)))).toBe(false)
  expect(readFileSync(join(f.dist, 'sitemap.xml'), 'utf8')).not.toContain('sitemap-styles-fr.xml')
})

it('the Worker routes only complete language segments and preserves the query', () => {
  for (const path of ['/styles/fr', '/styles/fr/', '/styles/fr/woodcut', '/styles/zh-TW/calendar/']) expect(projectForPath(path, env.LANGUAGES_B), path).toBe('B')
  for (const path of ['/styles/', '/styles/woodcut/', '/styles/en/woodcut/', '/styles/_astro/a.js', '/styles/france/', '/styles/fr.html', '/styles/de/fr/', '/other/styles/fr/', '/sitemap-styles-fr.xml', '/404.html', '/']) expect(projectForPath(path, env.LANGUAGES_B), path).toBe('A')
  expect(upstreamUrl('https://gladoffice.com/styles/fr/woodcut?q=a%20b&x=1', env)).toBe('https://styles2.pages.dev/styles/fr/woodcut?q=a%20b&x=1')
  expect(upstreamUrl('https://gladoffice.com/styles/_astro/a.js?v=2', env)).toBe('https://main.pages.dev/styles/_astro/a.js?v=2')
})

it('the Worker passes GET and HEAD headers, status and redirects through', async () => {
  const requests = []
  const responses = []
  vi.stubGlobal('fetch', async (request) => {
    requests.push(request)
    const response = new Response(request.method === 'HEAD' ? null : 'page', { status: 301, headers: { Location: '/styles/fr/woodcut/', 'X-Pages': 'kept' } })
    responses.push(response)
    return response
  })
  for (const method of ['GET', 'HEAD']) {
    const response = await router.fetch(new Request('https://gladoffice.com/styles/fr/woodcut?x=1', { method, headers: { 'If-None-Match': 'tag', Accept: 'text/html' } }), env)
    const upstream = requests.at(-1)
    expect(upstream.url).toBe('https://styles2.pages.dev/styles/fr/woodcut?x=1')
    expect(upstream.method).toBe(method)
    expect(upstream.headers.get('If-None-Match')).toBe('tag')
    expect(upstream.headers.get('Accept')).toBe('text/html')
    expect(upstream.redirect).toBe('manual')
    expect(response).toBe(responses.at(-1))
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe('/styles/fr/woodcut/')
    expect(response.headers.get('X-Pages')).toBe('kept')
    expect(await response.text()).toBe(method === 'HEAD' ? '' : 'page')
  }
})

it('the Worker refuses methods other than GET and HEAD', async () => {
  const response = await router.fetch(new Request('https://gladoffice.com/styles/fr/', { method: 'POST' }), env)
  expect(response.status).toBe(405)
  expect(response.headers.get('Allow')).toBe('GET, HEAD')
})

it('the build check rejects either style project over the host limits', () => {
  const first = [{ path: 'sitemap-styles-en.xml', size: 1 }, { path: 'styles/index.html', size: 1 }]
  const second = [{ path: '_headers', size: 1 }]
  expect(styleProjectErrors(first, second, [])).toEqual([])
  expect(styleProjectErrors(files('assets/', 20_001), second, []).join()).toMatch(/dist has 20,001 files/)
  expect(styleProjectErrors(first, files('styles/fr/', 20_001), ['fr']).join()).toMatch(/dist-styles2 has 20,001 files/)
  expect(styleProjectErrors(first, [{ path: 'styles/fr/large.html', size: 25 * 1024 * 1024 + 1 }], ['fr']).join()).toMatch(/dist-styles2\/styles\/fr\/large.html is over 25 MiB/)
})

it('the build check rejects a routing table that disagrees with the folders', () => {
  const first = [{ path: 'sitemap-styles-fr.xml', size: 1 }, { path: 'sitemap-styles-de.xml', size: 1 }, { path: 'sitemap-styles-en.xml', size: 1 }, { path: 'styles/index.html', size: 1 }, { path: 'styles/de/index.html', size: 1 }]
  const second = [{ path: '_headers', size: 1 }, { path: 'styles/fr/index.html', size: 1 }]
  expect(styleProjectErrors(first, second, ['fr'])).toEqual([])
  expect(styleProjectErrors(first, second, []).join()).toMatch(/styles\/fr\/index.html.*route/i)
  expect(styleProjectErrors(first, second, ['de']).join()).toMatch(/styles\/de\/index.html.*route/i)
  expect(styleProjectErrors([...first, ...second.slice(1)], second, ['fr']).join()).toMatch(/both projects/i)
  expect(styleProjectErrors([...first, { path: 'styles/fr/other.html', size: 1 }], second, ['fr']).join()).toMatch(/Language fr is in both projects/)
  for (const path of ['styles/woodcut/index.html', 'styles/_astro/a.css', '404.html', 'sitemap-styles-fr.xml', 'styles/en/index.html']) expect(styleProjectErrors(first, [...second, { path, size: 1 }], ['fr']).join(), path).toMatch(/first project/i)
  for (const languages of [['en'], ['unknown'], ['fr', 'fr']]) expect(styleProjectErrors(first, second, languages).length).toBeGreaterThan(0)
})
