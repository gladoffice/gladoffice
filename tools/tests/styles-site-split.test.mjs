// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { addStyleSite, SECOND_GROUP, splitStyleFiles } from '../add-styles-site.mjs'
import { projectForPath, siteFiles, styleProjectErrors, styleReferenceErrors, styleSiteHeaderErrors } from '../check-web-build.mjs'
import router from '../../workers/styles-router/index.js'

const APP = "/*\n  Content-Security-Policy: default-src 'self'\n  Cross-Origin-Embedder-Policy: require-corp\n"
const STYLES = "# The style site (hosting)\n/styles/*\n  ! Content-Security-Policy\n  ! Cross-Origin-Embedder-Policy\n  ! Content-Security-Policy-Report-Only\n  Content-Security-Policy: default-src 'self'\n"
const roots = []
const files = (prefix, count) => Array.from({ length: count }, (_, i) => ({ path: `${prefix}${i}.html`, size: 1 }))
const env = { ORIGIN_B: 'https://styles2.pages.dev' }

const routeConfig = (languages) => `routes = [${languages.flatMap((lang) => [lang, `${lang}/*`]).map((path) => `{ pattern = "gladoffice.com/styles/${path}", zone_name = "gladoffice.com" }`).join(', ')}]\n[vars]\nORIGIN_B = "${env.ORIGIN_B}"\n`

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
  for (const lang of ['fr', 'zh-TW', 'nl', 'it']) {
    put(styles, `styles/${lang}/index.html`)
    put(styles, `styles/${lang}/woodcut/index.html`)
    put(styles, `styles/${lang}/c/art/page/2/index.html`)
    put(styles, `sitemap-styles-${lang}.xml`, '<urlset/>')
  }
  for (let i = 0; i < 7; i++) put(styles, `styles/zh-TW/more-${i}.html`)
  put(styles, 'sitemap-styles-en.xml', '<urlset/>')
  put(styles, '_headers', STYLES)
  return { root, dist, styles, second, routerConfig, siteUrl: 'https://gladoffice.com/' }
}

function generatedConfig(root) {
  return readFileSync(join(root, 'workers/styles-router/wrangler.generated.toml'), 'utf8')
}

function routes(config) {
  const list = /^routes = \[(.*)\]$/m.exec(config)?.[1] ?? ''
  return [...list.matchAll(/\{ pattern = "([^"]+)", zone_name = "([^"]+)" \}/g)]
    .map(([, pattern, zone_name]) => ({ pattern, zone_name }))
}

function htmlPages(root) {
  return siteFiles(root).filter(({ path }) => path.endsWith('.html'))
    .map(({ path }) => ({ path, html: readFileSync(join(root, path), 'utf8') }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

it('the split keeps every style file in exactly one project and every old URL reaches it', () => {
  const f = fixture()
  const source = siteFiles(f.styles)
  const { languagesB } = addStyleSite(f)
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
  expect(styleProjectErrors(siteFiles(f.dist), siteFiles(f.second), generatedConfig(f.root))).toEqual([])
})

it('the second project gets exactly the fixed group, whatever the file counts', () => {
  const main = files('assets/', 6)
  const source = [
    { path: '_headers', size: 1 },
    ...['en', 'fr', 'de', 'ja', 'it', 'id'].map((lang) => ({ path: `sitemap-styles-${lang}.xml`, size: 1 })),
    ...files('styles/', 3),
    ...files('styles/fr/', 12),
    ...files('styles/de/', 8),
    ...files('styles/ja/', 4),
    ...files('styles/it/', 2),
    ...files('styles/id/', 30),
  ]
  const split = splitStyleFiles(main, source)
  expect(split.languagesB).toEqual(['id', 'it'])
  expect(split.second).toHaveLength(1 + 32)
  expect(split.first.map(({ path }) => path)).toContain('sitemap-styles-it.xml')
  expect(split.first.length).toBeLessThanOrEqual(19_000)
  expect(split.second.length).toBeLessThanOrEqual(19_000)
  expect(splitStyleFiles([...main].reverse(), [...source].reverse())).toMatchObject({ languagesB: split.languagesB })
  expect(SECOND_GROUP).toEqual(['it', 'nl', 'pl', 'cs', 'ms', 'he', 'th', 'vi', 'id'])
})

it('an oversized split is refused before changing the output', () => {
  expect(() => splitStyleFiles(files('assets/', 19_001), [])).toThrow(/19,000.*reduc|reduc.*19,000/i)
  expect(() => splitStyleFiles([], [
    { path: 'sitemap-styles-it.xml', size: 1 }, ...files('styles/it/', 19_000),
  ])).toThrow(/dist-styles2.*19,000/)
  expect(() => splitStyleFiles([], [
    { path: 'sitemap-styles-fr.xml', size: 1 }, ...files('styles/fr/', 19_000),
  ])).toThrow(/dist would hold.*19,000/)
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
  for (const lang of ['en', 'fr', 'zh-TW', 'nl', 'it']) {
    expect(index).toContain(`https://gladoffice.com/sitemap-styles-${lang}.xml`)
    expect(readFileSync(join(f.dist, `sitemap-styles-${lang}.xml`), 'utf8')).toBe('<urlset/>')
  }
  expect(readdirSync(f.second)).toEqual(['_headers', 'styles'])
})

it('splitting again removes stale languages and regenerates the routes', () => {
  const f = fixture()
  const { languagesB: old } = addStyleSite(f)
  expect(old.length).toBeGreaterThan(0)
  for (const lang of ['fr', 'zh-TW', 'nl', 'it']) {
    rmSync(join(f.styles, 'styles', lang), { recursive: true })
    rmSync(join(f.styles, `sitemap-styles-${lang}.xml`))
  }
  addStyleSite(f)
  expect(routes(generatedConfig(f.root))).toEqual([])
  expect(generatedConfig(f.root)).toContain('routes = []')
  expect(siteFiles(f.second).map(({ path }) => path)).toEqual(['_headers'])
  expect(siteFiles(f.dist).some(({ path }) => old.some((lang) => path.startsWith(`styles/${lang}/`)))).toBe(false)
  expect(readFileSync(join(f.dist, 'sitemap.xml'), 'utf8')).not.toContain('sitemap-styles-fr.xml')
})

it("generated routes exactly cover the second group's languages with bare and subtree patterns", () => {
  const f = fixture()
  const { languagesB } = addStyleSite(f)
  const actual = routes(generatedConfig(f.root))
  expect(languagesB).toEqual(['it', 'nl'])
  expect(actual).toHaveLength(languagesB.length * 2)
  expect(new Set(actual.map(({ pattern }) => pattern))).toEqual(new Set(
    languagesB.flatMap((lang) => [`gladoffice.com/styles/${lang}`, `gladoffice.com/styles/${lang}/*`]),
  ))
  expect(new Set(actual.map(({ zone_name }) => zone_name))).toEqual(new Set(['gladoffice.com']))
})

it('generated routes exclude English, the first group, assets and sitemaps', () => {
  const f = fixture()
  const { languagesB } = addStyleSite(f)
  const patterns = routes(generatedConfig(f.root)).map(({ pattern }) => pattern)
  const covered = (path) => patterns.some((pattern) => pattern.endsWith('/*')
    ? `gladoffice.com${path}`.startsWith(pattern.slice(0, -1)) : pattern === `gladoffice.com${path}`)
  expect(patterns.length).toBeGreaterThan(0)
  for (const lang of languagesB) {
    for (const path of [`/styles/${lang}`, `/styles/${lang}/`, `/styles/${lang}/woodcut`]) expect(covered(path), path).toBe(true)
    for (const path of [`/styles/${lang}ance`, `/styles/${lang}.html`]) expect(covered(path), path).toBe(false)
  }
  const firstGroup = ['fr', 'zh-TW'].filter((lang) => !languagesB.includes(lang))
  expect(firstGroup.length).toBeGreaterThan(0)
  for (const path of ['/styles/', '/styles/woodcut/', '/styles/en', '/styles/en/woodcut/', '/styles/_astro/a.js', '/styles/favicon.svg', '/styles/hero/a.webp', '/styles/404.html', '/styles/unknown/', '/sitemap.xml', '/sitemap-styles-fr.xml', '/404.html', ...firstGroup.flatMap((lang) => [`/styles/${lang}`, `/styles/${lang}/woodcut/`])]) expect(covered(path), path).toBe(false)
})

it('generated routes are top-level before vars and the config only needs ORIGIN_B', () => {
  const f = fixture()
  addStyleSite(f)
  const source = readFileSync(f.routerConfig, 'utf8')
  const config = generatedConfig(f.root)
  expect(source).not.toMatch(/^routes\s*=/m)
  expect(config.match(/^routes\s*=/gm)).toHaveLength(1)
  expect(config.indexOf('routes =')).toBeLessThan(config.search(/^\s*\[/m))
  expect(config).not.toMatch(/ORIGIN_A|LANGUAGES_B/)
  expect(config.slice(config.indexOf('[vars]'))).toMatch(/^\[vars\]\s+ORIGIN_B = ""\s*$/)
  const list = /^routes = \[(.*)\]$/m.exec(config)[1]
  expect(list.replace(/\{ pattern = "[^"]+", zone_name = "gladoffice\.com" \}/g, '').replace(/[,\s]/g, '')).toBe('')
})

it('the Worker proxies GET and HEAD to ORIGIN_B preserving path, query, headers, status and redirects', async () => {
  const requests = []
  const responses = []
  vi.stubGlobal('fetch', async (request) => {
    requests.push(request)
    const response = new Response(request.method === 'HEAD' ? null : 'page', { status: 301, headers: { Location: '/styles/fr/woodcut/', 'X-Pages': 'kept' } })
    responses.push(response)
    return response
  })
  for (const method of ['GET', 'HEAD']) {
    const response = await router.fetch(new Request('https://gladoffice.com/styles/fr/woodcut?q=a%20b&x=1', { method, headers: { 'If-None-Match': 'tag', Accept: 'text/html' } }), env)
    const upstream = requests.at(-1)
    expect(upstream.url).toBe('https://styles2.pages.dev/styles/fr/woodcut?q=a%20b&x=1')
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
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await router.fetch(new Request('https://gladoffice.com/styles/fr/', { method }), env)
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET, HEAD')
    expect(await response.text()).toBe('Use GET or HEAD to read the style site.')
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('the build check rejects either style project over the host limits', () => {
  const first = [{ path: 'sitemap-styles-en.xml', size: 1 }, { path: 'styles/index.html', size: 1 }]
  const second = [{ path: '_headers', size: 1 }]
  expect(styleProjectErrors(first, second, routeConfig([]))).toEqual([])
  expect(styleProjectErrors(files('assets/', 20_001), second, routeConfig([])).join()).toMatch(/dist has 20,001 files/)
  expect(styleProjectErrors(first, files('styles/fr/', 20_001), routeConfig(['fr'])).join()).toMatch(/dist-styles2 has 20,001 files/)
  expect(styleProjectErrors(first, [{ path: 'styles/fr/large.html', size: 25 * 1024 * 1024 + 1 }], routeConfig(['fr'])).join()).toMatch(/dist-styles2\/styles\/fr\/large.html is over 25 MiB/)
})

it('the build check rejects a routing table that disagrees with the folders', () => {
  const first = [{ path: 'sitemap-styles-fr.xml', size: 1 }, { path: 'sitemap-styles-de.xml', size: 1 }, { path: 'sitemap-styles-en.xml', size: 1 }, { path: 'styles/index.html', size: 1 }, { path: 'styles/de/index.html', size: 1 }]
  const second = [{ path: '_headers', size: 1 }, { path: 'styles/fr/index.html', size: 1 }]
  expect(styleProjectErrors(first, second, routeConfig(['fr']))).toEqual([])
  expect(styleProjectErrors(first, second, routeConfig([])).join()).toMatch(/styles\/fr\/index.html.*route/i)
  expect(styleProjectErrors(first, second, routeConfig(['de'])).join()).toMatch(/styles\/de\/index.html.*route/i)
  expect(styleProjectErrors([...first, ...second.slice(1)], second, routeConfig(['fr'])).join()).toMatch(/both projects/i)
  expect(styleProjectErrors([...first, { path: 'styles/fr/other.html', size: 1 }], second, routeConfig(['fr'])).join()).toMatch(/Language fr is in both projects/)
  for (const path of ['styles/woodcut/index.html', 'styles/_astro/a.css', '404.html', 'sitemap-styles-fr.xml', 'styles/en/index.html']) expect(styleProjectErrors(first, [...second, { path, size: 1 }], routeConfig(['fr'])).join(), path).toMatch(/first project/i)
  for (const config of [
    '[vars]\n' + routeConfig(['fr']),
    routeConfig(['fr']).replace(', { pattern = "gladoffice.com/styles/fr/*", zone_name = "gladoffice.com" }', ''),
    routeConfig(['fr']).replace('gladoffice.com/styles/fr/*', 'gladoffice.com/styles/fr*'),
    routeConfig(['fr']).replace('zone_name = "gladoffice.com"', 'zone_name = "other.com"'),
  ]) expect(styleProjectErrors(first, second, config).join()).toMatch(/route/i)
  for (const languages of [['en'], ['unknown'], ['fr', 'fr']]) expect(styleProjectErrors(first, second, routeConfig(languages)).length).toBeGreaterThan(0)
})

it('the shared-asset check resolves HTML references through the first project or a language route', () => {
  const f = fixture()
  put(f.styles, 'styles/favicon.svg')
  put(f.styles, 'styles/hero/b.webp')
  put(f.styles, 'styles/hero/c.webp')
  put(f.styles, 'styles/hero/d.webp')
  put(f.styles, 'styles/hero/e.webp')
  const { languagesB } = addStyleSite(f)
  const lang = languagesB[0]
  put(f.second, `styles/${lang}/index.html`, `
    <link rel="stylesheet" href="/styles/_astro/main.css?v=1&amp;x=2">
    <link rel=icon href=/styles/favicon.svg>
    <a href='/styles/woodcut'>English</a><a href="/styles/">Home</a>
    <a href="/styles/${lang}">Language</a><a href="/styles/${lang}/woodcut">Style</a>
    <a href="/styles/${lang}/c/art/page/2/">Next</a>
    <img src='/styles/hero/a.webp#image' srcset="/styles/hero/b.webp 1x, /styles/hero/c.webp 2x">
    <div style="background: url('/styles/hero/d.webp')"></div>
    <style>.hero { background: url(/styles/hero/e.webp) } .other { background: url("/styles/hero/a.webp") }</style>
    <meta property="og:image" content="/styles/hero/a.webp">
    <img src="https://gladoffice.com/styles/_astro/ignored.css">
  `)
  put(f.dist, 'styles/flat.html')
  put(f.second, `styles/${lang}/flat.html`)
  put(f.second, `styles/${lang}/links.html`, `<a href="/styles/flat">Flat</a><a href="/styles/${lang}/flat">Routed</a>`)
  const first = siteFiles(f.dist)
  const second = siteFiles(f.second)
  const pages = htmlPages(f.second)
  expect(styleReferenceErrors(first, second, languagesB, pages)).toEqual([])
  expect(styleProjectErrors(first, second, generatedConfig(f.root), [], pages)).toEqual([])
})

it('the shared-asset check rejects missing assets and unrouted second-project-only files', () => {
  const f = fixture()
  const { languagesB } = addStyleSite(f)
  const page = `styles/${languagesB[0]}/index.html`
  for (const reference of [
    '<link rel="stylesheet" href="/styles/_astro/missing.css">',
    "<img src='/styles/hero/missing.webp'>",
    '<img srcset="/styles/hero/a.webp 1x, /styles/hero/missing.webp 2x">',
    '<style>.hero { background: url(/styles/hero/missing.webp) }</style>',
    '<meta property="og:image" content="/styles/hero/missing.webp">',
  ]) {
    put(f.second, page, reference)
    const errors = styleReferenceErrors(siteFiles(f.dist), siteFiles(f.second), languagesB, htmlPages(f.second))
    expect(errors.join(), reference).toMatch(/missing.*dist\//)
    expect(errors.join()).toContain(page)
  }
  put(f.second, 'styles/_astro/only-second.css')
  put(f.second, page, '<link href="/styles/_astro/only-second.css">')
  const first = siteFiles(f.dist)
  const second = siteFiles(f.second)
  const pages = htmlPages(f.second)
  expect(styleReferenceErrors(first, second, languagesB, pages).join()).toMatch(/only-second.*no Worker route/)
  expect(styleProjectErrors(first, second, generatedConfig(f.root), [], pages).join()).toMatch(/only-second.*no Worker route/)
})
