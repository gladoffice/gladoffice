// SPDX-License-Identifier: Apache-2.0
// gladoffice.com's Cloudflare configuration (docs/spec/architecture.md, Build and hosting):
// four Workers with static assets only, no Worker script, on path routes of the one domain.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  misroutedFiles,
  readSiteWorkers,
  sectionRoutes,
  servedPath,
  workerFor,
} from '../../apps/web/config/site-workers.ts'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const workers = readSiteWorkers(ROOT)
const site = (name) => workers.find((worker) => worker.site === name)
const LANGS = [
  ...readFileSync(new URL('../../packages/i18n/src/index.ts', import.meta.url), 'utf8')
    .match(/export const LANGS[^=]*= \[([^\]]*)\]/)[1]
    .matchAll(/'([^']+)'/g),
].map((match) => match[1])
const SECTIONS = ['styles', 'help', 'docs']

test('each wrangler file deploys its folder as static assets only, with our 404 pages', () => {
  assert.deepEqual(
    workers.map(({ config, directory }) => [config, directory]),
    [
      ['wrangler.toml', 'dist'],
      ['wrangler.styles.toml', 'dist-styles'],
      ['wrangler.help.toml', 'dist-help'],
      ['wrangler.docs.toml', 'dist-docs'],
    ],
  )
  const names = new Set()
  for (const { config } of workers) {
    const text = readFileSync(new URL(`../../${config}`, import.meta.url), 'utf8')
    assert.equal(text.split('\n')[0], '# SPDX-License-Identifier: Apache-2.0', config)
    // the settings, without comments and blank lines
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.replace(/#.*$/, '').trim())
      .filter(Boolean)
    const name = lines.map((line) => /^name = "([a-z0-9-]+)"$/.exec(line)?.[1]).find(Boolean)
    assert.ok(name && !names.has(name), `${config}: a name of its own`)
    names.add(name)
    assert.ok(lines.some((line) => /^compatibility_date = "\d{4}-\d{2}-\d{2}"$/.test(line)))
    // only the routes on gladoffice.com answer, never a workers.dev address
    assert.ok(lines.includes('workers_dev = false'), `${config}: workers_dev = false`)
    const assets = lines.indexOf('[assets]')
    assert.ok(assets > 0, `${config}: an [assets] table`)
    assert.deepEqual(lines.slice(assets + 1).sort(), [
      `directory = "./${workers.find((w) => w.config === config).directory}"`,
      'not_found_handling = "404-page"',
    ])
    // no Worker script, nothing that runs one first, no binding to call one
    for (const key of ['main', 'run_worker_first', 'binding', 'route'])
      assert.ok(!lines.some((line) => line.startsWith(`${key} `)), `${config}: no ${key}`)
    // hash routes (#/…): a missing path is a 404, never the app's index.html
    assert.ok(!lines.some((line) => line.includes('single-page-application')), config)
    // nothing besides the assets table
    assert.deepEqual(
      lines.filter((line) => line.startsWith('[') && !line.startsWith('[assets]')),
      [],
      config,
    )
  }
  for (const { config, routes } of workers) {
    assert.ok(routes.length, `${config}: routes`)
    for (const pattern of routes) {
      assert.match(pattern, /^gladoffice\.com\/[^*]*\*?$/, `${config}: ${pattern}`)
      assert.ok(
        readFileSync(new URL(`../../${config}`, import.meta.url), 'utf8').includes(
          `{ pattern = "${pattern}", zone_name = "gladoffice.com" }`,
        ),
        `${config}: ${pattern} in the gladoffice.com zone`,
      )
    }
  }
  // no pattern twice, in one Worker or across them
  const all = workers.flatMap(({ routes }) => routes)
  assert.equal(new Set(all).size, all.length)
})

test("each section's routes are its sitemaps, then the section in every language, the language first", () => {
  // owner, 2026-12-01: `/styles`, `/de/styles`, `/help`, `/de/help`, `/docs`, `/de/docs`
  for (const section of SECTIONS)
    assert.deepEqual(site(section).routes, sectionRoutes(section, LANGS), section)
  assert.deepEqual(sectionRoutes('help', ['en', 'de']), [
    'gladoffice.com/sitemap-help-*',
    'gladoffice.com/help',
    'gladoffice.com/help/*',
    'gladoffice.com/de/help',
    'gladoffice.com/de/help/*',
  ])
})

test('each path of gladoffice.com goes to the Worker whose folder holds it', () => {
  const at = (path) => workerFor(path, workers)?.site
  // the app takes everything the others leave, its static pages in every language among them
  for (const path of [
    '/',
    '/about',
    '/de/about',
    '/de/404',
    '/assets/x.js',
    '/new/doc',
    '/stylesheet.css',
  ])
    assert.equal(at(path), 'app', path)
  for (const section of SECTIONS) {
    for (const path of [
      `/${section}`,
      `/${section}/`,
      `/${section}/x`,
      `/sitemap-${section}-en.xml`,
    ])
      assert.equal(at(path), section, path)
    for (const lang of LANGS.filter((l) => l !== 'en'))
      for (const path of [`/${lang}/${section}`, `/${lang}/${section}/`, `/${lang}/${section}/a/b`])
        assert.equal(at(path), section, path)
  }
  for (const path of [
    '/help/apps/pdf',
    '/help/_assets/a.css',
    '/docs/_assets/a.js',
    '/docs/samples/a.glad',
  ])
    assert.ok(at(path) !== 'app', path)
  // the old root addresses of the Help pages are no longer claimed: the app answers them
  for (const path of [
    '/knowledge',
    '/apps',
    '/apps/pdf',
    '/formats/docx',
    '/conversions',
    '/conversions/docx-to-pdf',
    '/de/apps/pdf',
    '/de/knowledge',
    '/_knowledge/theme.css',
  ])
    assert.equal(at(path), 'app', path)
  // /convert is the app's: Batch convert and the converter's files (the Help site's
  // conversions are under /help/conversions)
  for (const path of [
    '/convert',
    '/de/convert',
    '/convert/docx-to-pdf',
    '/convert/manifest.json',
    '/convert/writer.0a1b2c3d/runner.html',
    '/convert/impress.0a1b2c3d/parts.json',
    '/convert/calc.0a1b2c3d/wasm.0.abc.gz',
  ])
    assert.equal(at(path), 'app', path)
  // a path that only starts like a section is the app's
  for (const path of ['/helpful', '/stylesheet', '/docs.html', '/de/helpx', '/docsx'])
    assert.equal(at(path), 'app', path)
})

test('a 404 page is no misrouted file', () => {
  // a folder's 404.html is its Worker's not-found page, never an address of its own
  assert.deepEqual(
    misroutedFiles(site('help'), ['404.html', 'de/404.html', 'de/about.html'], workers),
    ['de/about.html'],
  )
  assert.deepEqual(misroutedFiles(site('styles'), ['404.html', 'x.html'], workers), ['x.html'])
  // nor is a section's build record, which only the deploy guard reads (tools/build-source.mjs)
  for (const name of ['styles', 'help', 'docs'])
    assert.deepEqual(
      misroutedFiles(site(name), ['gladoffice-build.json', 'de/gladoffice-build.json'], workers),
      ['de/gladoffice-build.json'],
    )
})

test('a file another Worker would answer fails the deploy check', () => {
  assert.equal(servedPath('index.html'), '/')
  assert.equal(servedPath('zh/styles/index.html'), '/zh/styles/')
  assert.equal(servedPath('help/apps/pdf.html'), '/help/apps/pdf')
  assert.equal(servedPath('_headers'), undefined)
  assert.deepEqual(
    misroutedFiles(
      site('app'),
      ['index.html', 'about.html', 'de/about.html', 'convert/writer.1/runner.js', '_headers'],
      workers,
    ),
    [],
  )
  // the app may never grow a page on another site's path
  assert.deepEqual(
    misroutedFiles(site('app'), ['help/x.html', 'styles/y.html', 'de/docs.html'], workers),
    ['help/x.html', 'styles/y.html', 'de/docs.html'],
  )
  // a style, Help or docs file outside its routes could never be reached
  assert.deepEqual(
    misroutedFiles(
      site('styles'),
      ['styles/a.html', 'de/styles/a.html', 'sitemap-styles-en.xml', 'x.html', 'styles-x.html'],
      workers,
    ),
    ['x.html', 'styles-x.html'],
  )
  assert.deepEqual(
    misroutedFiles(
      site('help'),
      [
        'help.html',
        'de/help.html',
        'de/help/apps/pdf.html',
        'help/conversions/a-to-b.html',
        'help/_assets/a.css',
        'sitemap-help-de.xml',
        'de/about.html',
        'apps/pdf.html',
        'convert/a-to-b.html',
      ],
      workers,
    ),
    ['de/about.html', 'apps/pdf.html', 'convert/a-to-b.html'],
  )
  assert.deepEqual(
    misroutedFiles(
      site('docs'),
      ['docs.html', 'docs/cli.html', 'sitemap-docs-en.xml', 'cli.html'],
      workers,
    ),
    ['cli.html'],
  )
})
