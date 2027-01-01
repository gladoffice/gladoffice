// SPDX-License-Identifier: Apache-2.0
// Site metadata (docs/spec/architecture.md, Site metadata): JSON-LD, sitemap, llms.txt,
// and the .glad JSON Schema (agents.md: agents-md.test.ts).
import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import { htmlLang, LANGS } from '@gladoffice/i18n'
import { parseGladOfficeFile } from '../../../packages/artboard/src/export/gladoffice-file'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import {
  GLAD_MEDIA_SRC,
  GLAD_SCHEMA_VERSION,
  flaglessPattern,
  gladSchema,
} from '../../../packages/artboard/src/export/glad-schema'
import {
  gladJsonEntries,
  readGladEntries,
  writeGlad,
} from '@gladoffice/artboard/export/glad-package'
import { newNotes } from '@gladoffice/artboard/export/glad-files'
import { docKindFor } from '../../../packages/artboard/src/utils/pages'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import {
  DEFAULT_SITE_URL,
  hreflang,
  notFoundFiles,
  OG_IMAGE,
  siteLangs,
  sitePageFiles,
  withAppTheme,
} from '../config/site-pages'
import { servedPath } from '../config/site-workers'
import { readPage, siteErrors } from '../../../tools/site-head-audit.mjs'
import { SITE_DICTIONARIES } from '../site'
import { APP_DESCRIPTION } from '../site/en'
import { sitePagePath, type SitePage } from '../src/site-links'
import {
  ENVELOPE_SCHEMA_FILES,
  GLAD_SCHEMA_FILES,
  GLADMUSIC_SCHEMA_FILES,
  envelopeSchemaFile,
  gladSchemaFile,
  jsonLdScript,
  libraryCounts,
  siteJsonLd,
  siteMeta,
  siteMetaFiles,
  sitemapXml,
} from '../config/site-meta'
import { shownLibrary } from '../src/template-counts'
import { sitemapIndexXml } from '../config/sitemap-index'
import { escapeMarkup } from '@gladoffice/platform/escape'

// Former and internal project names, built from parts so this file never spells them.
const INTERNAL_NAMES = new RegExp(
  ['offic' + 'ed', 'one\\s*true\\s*pdf', 'open' + 'artboard', 'svg\\s*' + 'workshop'].join('|'),
  'i',
)

const SITE = DEFAULT_SITE_URL
const pageFiles = await sitePageFiles({ version: '1.0.0', siteUrl: SITE })
const templatesDir = resolve('../../packages/templates/templates')
// A sparse worktree has no template files (AGENTS.md, sparse builds): the tests that read
// real templates are skipped there, the others still run.
const hasTemplates = existsSync(templatesDir)
const withTemplates = it.skipIf(!hasTemplates)

describe('JSON-LD', () => {
  it('the home page JSON-LD parses and describes the app', () => {
    const plugin = siteMeta({ siteUrl: SITE })
    const hook = plugin.transformIndexHtml as {
      handler: (html: string, context: { path: string }) => string
    }
    const html = hook.handler(readFileSync(resolve('index.html'), 'utf8'), {
      path: '/index.html',
    })
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    expect(blocks).toHaveLength(1)
    expect(blocks[0]!.index).toBeLessThan(html.indexOf('</head>'))
    const data = JSON.parse(blocks[0]![1]!)
    expect(data).toEqual(siteJsonLd(SITE))
    expect(data).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'GladOffice',
      url: SITE,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any (web browser)',
      offers: { '@type': 'Offer', price: '0' },
      isAccessibleForFree: true,
      image: `${SITE}og-image.png`,
    })
    expect(data.description).toBeTruthy()
    expect(data.license).toBe(`${SITE}licenses/LICENSE`)
    expect(data.inLanguage).toHaveLength(LANGS.length)
    expect(data.featureList.length).toBeGreaterThan(5)
    // other pages keep their head as it is (in dev, with no bundle to preload a font from)
    expect(hook.handler('<head></head>', { path: '/editor.html' })).toBe('<head></head>')
  })

  it('the app page and editor.html preload the Inter Latin slice, once, before their CSS', () => {
    const hook = siteMeta({ siteUrl: SITE }).transformIndexHtml as {
      handler: (html: string, context: { path: string; bundle?: object }) => string
    }
    const asset = (fileName: string, name: string) => ({ type: 'asset', fileName, names: [name] })
    const bundle = Object.fromEntries(
      [
        asset('assets/Inter-latin-ext-B1c2D3e4.woff2', 'Inter-latin-ext.woff2'),
        asset('assets/Inter-latin-A1b2C3d4.woff2', 'Inter-latin.woff2'),
        asset('assets/Inter-greek-C1d2E3f4.woff2', 'Inter-greek.woff2'),
      ].map((file) => [file.fileName, file]),
    )
    const built =
      '<head><title>x</title><script type="module" crossorigin src="./assets/a.js"></script>' +
      '<link rel="stylesheet" crossorigin href="./assets/a.css"></head>'
    const tag =
      '<link rel="preload" href="./assets/Inter-latin-A1b2C3d4.woff2" as="font" type="font/woff2" crossorigin>'
    for (const path of ['/index.html', '/editor.html']) {
      const html = hook.handler(built, { path, bundle })
      expect(html.split('rel="preload"'), path).toHaveLength(2)
      expect(html, path).toContain(`<title>x</title>${tag}<script type="module"`)
    }
    // the dev server has no bundle: its CSS comes with the script
    expect(hook.handler(built, { path: '/editor.html' })).toBe(built)
  })

  it('the JSON-LD names no site but schema.org and our own', () => {
    const urls = JSON.stringify(siteJsonLd(SITE)).match(/https?:\/\/[^"\s]+/g) ?? []
    for (const url of urls)
      expect(url === 'https://schema.org' || url.startsWith(SITE), url).toBe(true)
    expect(jsonLdScript(SITE)).not.toMatch(/<(?!script|\/script)/)
  })
})

describe('sitemap', () => {
  it('the sitemap lists the app and every About and Privacy page with its alternates', () => {
    const xml = sitemapXml(SITE)
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs.sort()).toEqual(
      [SITE, ...Object.keys(pageFiles).map((file) => SITE + file.replace(/\.html$/, ''))].sort(),
    )
    expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE}zh/about"/>`)
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}privacy"/>`,
    )
    expect(siteMetaFiles(SITE)['sitemap-app.xml']).toBe(xml)
    expect(locs.length).toBeLessThan(50_000)
    expect(Buffer.byteLength(xml)).toBeLessThan(50 * 1024 * 1024)
  })

  it("the sitemap index lists the app's sitemap and the style, Help and docs sitemaps present", () => {
    const sitemaps = (xml: string) =>
      [...xml.matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/g)].map((m) => m[1])
    expect(siteMetaFiles(SITE)['sitemap.xml']).toMatch(/^<\?xml[^]*<sitemapindex /)
    // the build alone: the app's sitemap
    expect(sitemaps(siteMetaFiles(SITE)['sitemap.xml']!)).toEqual([`${SITE}sitemap-app.xml`])
    // with the style and Help sites and the docs (tools/sitemap-index.mjs): one per language
    expect(
      sitemaps(
        sitemapIndexXml(SITE, [
          'sitemap-styles-zh-TW.xml',
          'sitemap-app.xml',
          'sitemap-styles-en.xml',
          'sitemap-help-en.xml',
          'sitemap-docs-en.xml',
          'sitemap-knowledge-en.xml',
          'sitemap.xml',
          'robots.txt',
        ]),
      ),
    ).toEqual([
      `${SITE}sitemap-app.xml`,
      `${SITE}sitemap-docs-en.xml`,
      `${SITE}sitemap-help-en.xml`,
      `${SITE}sitemap-styles-en.xml`,
      `${SITE}sitemap-styles-zh-TW.xml`,
    ])
  })

  it('robots.txt names the sitemap and keeps nothing from a crawler', () => {
    const robots = readFileSync(resolve('public/robots.txt'), 'utf8')
    expect(robots).toContain('Sitemap: https://gladoffice.com/sitemap.xml')
    // a page draws only with its scripts, styles and pictures, and noindex is read on the page
    expect(robots).not.toMatch(/^Disallow: *\S/m)
  })

  it('serves llms.txt, agents.md and the schema with their types', () => {
    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    expect(headersForPath(rules, '/llms.txt')['Content-Type']).toBe('text/plain; charset=utf-8')
    expect(headersForPath(rules, '/agents.md')['Content-Type']).toBe('text/markdown; charset=utf-8')
    for (const file of [...GLAD_SCHEMA_FILES, ...ENVELOPE_SCHEMA_FILES])
      expect(headersForPath(rules, `/${file}`)['Content-Type']).toBe('application/schema+json')
  })
})

/** the Help sections and docs pages llms.txt links (the sites' sitemaps, 2026-12-19) */
const HELP_SECTIONS = [
  'apps',
  'getting-started',
  'formats',
  'conversions',
  'office-files',
  'ai',
].concat(['shortcuts', 'privacy', 'troubleshooting'])
const DOCS_PAGES = ['cli', 'mcp', 'ai-guide', 'ai-guide/design', 'ai-guide/check', 'versioning']
  .concat(['samples', 'changelog', 'ai-operations', 'file-formats'])
  .concat(
    ['docs', 'sheets', 'slides', 'design', 'pdf', 'image', 'svg', 'music', 'audio', 'text'].map(
      (k) => `ai-operations/${k}`,
    ),
  )
  .concat(['glad', 'gladdoc', 'gladsheet', 'gladmusic'].map((f) => `file-formats/${f}`))

describe('llms.txt', () => {
  const text = siteMetaFiles(SITE)['llms.txt']!
  it("llms.txt and the JSON-LD count the libraries and name the version from the build's own data", () => {
    const json = (path: string) => JSON.parse(readFileSync(resolve('../..', path), 'utf8'))
    const over = (n: number) => `${(Math.floor(n / 100) * 100).toLocaleString('en')}`
    const { v, i } = json('packages/templates/src/index.json').category
    const index = (i as number[]).map((at) => ({ category: v[at] as string }))
    const templates = over(index.length)
    // a build without Video counts what its gallery shows
    const without = shownLibrary({ index }, false).index.length
    expect(without).toBeLessThan(index.length)
    expect(libraryCounts(false).templates).toBe(over(without))
    for (const lang of siteLangs().filter((code) => code !== 'en'))
      for (const page of ['about', 'privacy']) expect(text).toContain(`(${SITE}${lang}/${page})`)
    expect(text).toContain(`Over ${templates} templates`)
    expect(text).toContain(
      `over ${over(json('packages/templates/src/counts.json').styles)} visual styles`,
    )
    expect(text).toContain(`Version online: ${json('package.json').version}.`)
    expect(text).toContain(`The interface is in ${LANGS.length} languages`)
    expect(text).not.toMatch(/\{\w+\}/)
    expect(JSON.stringify(siteJsonLd(SITE).featureList)).toContain(`Over ${templates} templates`)
  })
  it('llms-full.txt is llms.txt followed by agents.md, served as text', () => {
    const full = siteMetaFiles(SITE)['llms-full.txt']!
    expect(full.startsWith(text)).toBe(true)
    expect(full.endsWith(readFileSync(resolve('public/agents.md'), 'utf8'))).toBe(true)
    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    expect(headersForPath(rules, '/llms-full.txt')['Content-Type']).toBe(
      'text/plain; charset=utf-8',
    )
  })
  it('llms.txt has a title, a summary and links only to pages the site has', () => {
    expect(text.startsWith('# GladOffice\n\n> ')).toBe(true)
    const own = new Set([
      '',
      ...Object.keys(pageFiles).map((file) => file.replace(/\.html$/, '')),
      ...Object.keys(siteMetaFiles(SITE)),
      ...readdirSync(resolve('public')),
      // copied and generated by the build (vite.config.ts)
      'licenses/LICENSE',
      'licenses/NOTICE.md',
      'licenses/THIRD-PARTY-NOTICES.txt',
      // the style site, deployed beside the app, the language first (docs/spec/styles-site.md)
      ...LANGS.map((lang) => `${lang === 'en' ? '' : `${lang}/`}styles/`),
      // the Help site in every language and the English docs site, deployed beside the app
      // (docs/spec/help-site.md, docs/spec/docs-site.md); their own sitemaps list every page
      ...LANGS.map((lang) => `${lang === 'en' ? '' : `${lang}/`}help`),
      ...HELP_SECTIONS.map((page) => `help/${page}`),
      'docs',
      ...DOCS_PAGES.map((page) => `docs/${page}`),
    ])
    const links = [...text.matchAll(/\]\((https?:[^)]+)\)/g)].map((m) => m[1]!)
    expect(links.length).toBeGreaterThan(8)
    for (const link of links) {
      expect(link.startsWith(SITE), link).toBe(true)
      expect(own.has(link.slice(SITE.length)), link).toBe(true)
    }
    expect(text).toContain('(https://gladoffice.com/agents.md)')
    expect(text).toContain('(https://gladoffice.com/schema/glad.json)')
    expect(text).toContain('## Styles')
    expect(text).toContain('(https://gladoffice.com/styles/)')
    expect(text).not.toMatch(/GenOffice|Genspark/i)
    expect(text).not.toMatch(INTERNAL_NAMES)
  })
})

/** a package's JSON files by path, parsed */
type GladFiles = Record<string, unknown>

/** a template's pages as the .glad file a user would save: its JSON files (schema 6) */
function templateFile(name: string): GladFiles {
  const t = JSON.parse(readFileSync(resolve(templatesDir, name), 'utf8'))
  const doc = parseGladOfficeFile(
    JSON.stringify({
      schema: GLAD_SCHEMA_VERSION,
      id: t.id,
      name: t.name,
      kind: docKindFor(t.category),
      width: t.width,
      height: t.height,
      pages: t.pages,
      createdAt: 1,
      updatedAt: 1,
    }),
  )
  return Object.fromEntries(
    [...gladJsonEntries(doc)].map(([path, text]) => [path, JSON.parse(text)]),
  )
}

/** whether GladOffice opens a package of these JSON files */
/** the reader opens the files as they are: no refusal and no value reset (the schema's
 * verdict; a file with a reset still opens, and the design check names the reset) */
const opens = async (files: GladFiles) => (await resetsOf(files))?.length === 0

/** the values the reader resets while it opens these files; undefined when it refuses them */
const resetsOf = async (files: GladFiles) => {
  const entries = new Map(
    Object.entries(files).map(([path, value]) => [path, strToU8(JSON.stringify(value))]),
  )
  const notes = newNotes()
  return readGladEntries(entries, notes).then(
    () => notes.resets!,
    () => undefined,
  )
}

/**
 * the reset of a relation no schema of values can see (docs/spec/editors/design.md, The
 * published JSON Schema): a text whose runs no longer join to its `text` drops its runs
 */
const runsAgainstText = (files: GladFiles, path: (string | number)[], resets: string[]) => {
  // the damage is the text itself, or a value inside its paragraphs
  const at = path.indexOf('paragraphs')
  if (at < 0 && path.at(-1) !== 'text') return false
  const elementPath = path.slice(0, at < 0 ? -1 : at)
  let element = files as Record<string | number, unknown>
  for (const key of elementPath) element = element[key] as Record<string | number, unknown>
  const { text, paragraphs } = element as { text?: unknown; paragraphs?: unknown }
  if (typeof text !== 'string' || !Array.isArray(paragraphs)) return false
  const joined = paragraphs
    .map((p: { runs: { text: string }[] }) => p.runs.map((r) => r.text).join(''))
    .join('\n')
  const where = `${elementPath[0]}: ${elementPath
    .slice(1)
    .map((key) => (typeof key === 'number' ? `[${key}]` : `.${key}`))
    .join('')
    .replace(/^\./, '')}.paragraphs: `
  return (
    joined !== text &&
    resets.length === 1 &&
    resets[0]!.startsWith(where) &&
    resets[0]!.endsWith(' was dropped')
  )
}

const CAMERA = { azimuth: 0, elevation: 0, distance: 3, fov: 45, target: [0, 0, 0] }

describe('the .gladdoc, .gladsheet, .gladaudio and .gladsound JSON Schemas', () => {
  it('are published as the current schema and one pinned to its version, each with its own address', () => {
    expect(ENVELOPE_SCHEMA_FILES).toEqual([
      'schema/gladdoc.json',
      'schema/gladdoc-1.0.json',
      'schema/gladsheet.json',
      'schema/gladsheet-1.0.json',
      'schema/gladaudio.json',
      'schema/gladaudio-1.4.json',
      'schema/gladsound.json',
      'schema/gladsound-1.0.json',
    ])
    const files = siteMetaFiles(SITE)
    for (const file of ENVELOPE_SCHEMA_FILES) {
      const published = JSON.parse(files[file]!)
      expect(published.$id).toBe(SITE + file)
      expect(published).toEqual(envelopeSchemaFile(SITE, file))
      expect(new Ajv2020({ strict: true }).compile(published)).toBeTypeOf('function')
    }
    expect(JSON.parse(files['schema/gladdoc.json']!).properties.format).toEqual({
      const: 'gladdoc',
    })
    expect(JSON.parse(files['schema/gladsheet-1.0.json']!).properties.format).toEqual({
      const: 'gladsheet',
    })
    expect(JSON.parse(files['schema/gladaudio.json']!).properties.format).toEqual({
      const: 'gladaudio',
    })
  })
})

describe('.glad JSON Schema', () => {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  const validateDocument = ajv.compile(gladSchema(`${SITE}schema/glad.json`))
  const validatePage = ajv.getSchema(`${SITE}schema/glad.json#/$defs/page`)!
  let errors = ''
  /** document.json against the root, each page file against `#/$defs/page` */
  const validate = (files: GladFiles) =>
    Object.entries(files).every(([path, value]) => {
      const check = path === 'document.json' ? validateDocument : validatePage
      const valid = check(value)
      errors = valid ? '' : `${path}: ${ajv.errorsText(check.errors)}`
      return valid
    })
  const names = (hasTemplates ? readdirSync(templatesDir) : [])
    .filter((name) => name.endsWith('.json'))
    .sort()
  // about 50, spread over the whole library
  const sample = names.filter((_, n) => n % Math.max(1, Math.floor(names.length / 50)) === 0)

  it("the package's JSON files pass the published JSON Schema, media paths and all", async () => {
    const video = 'data:video/mp4;base64,AAAAIGZ0eXA='
    const glb = `data:model/gltf-binary;base64,${btoa('glTF')}`
    const box = { id: 'v', x: 0, y: 0, width: 9, height: 9 }
    const doc = {
      schema: GLAD_SCHEMA_VERSION,
      id: 'd',
      name: 'Media',
      width: 100,
      height: 100,
      createdAt: 1,
      updatedAt: 1,
      pages: [
        {
          id: 'p',
          elements: [
            { ...box, type: 'media', kind: 'video', src: video, mimeType: 'video/mp4' },
            { ...box, id: 'm', type: 'model3d', src: glb, camera: CAMERA },
          ],
        },
      ],
    }
    const files = Object.fromEntries(
      Object.entries(unzipSync(await writeGlad(doc as never)))
        .filter(([path]) => path.endsWith('.json'))
        .map(([path, bytes]) => [path, JSON.parse(strFromU8(bytes))]),
    )
    expect(Object.keys(files).sort()).toEqual(['document.json', 'pages/p.json'])
    const text = JSON.stringify(files['pages/p.json'])
    expect(text).toMatch(/"src":"media\/[0-9a-f]{16}\.mp4"/)
    expect(text).toMatch(/"src":"media\/[0-9a-f]{16}\.glb"/)
    expect(validate(files), errors).toBe(true)
  })

  it('the published schema files are the schema, each with its own address', () => {
    expect(GLAD_SCHEMA_FILES).toContain('schema/glad-6.0.json')
    for (const file of GLAD_SCHEMA_FILES) {
      const published = JSON.parse(siteMetaFiles(SITE)[file]!)
      expect(published.$id).toBe(SITE + file)
      expect(published).toEqual(gladSchemaFile(SITE, file))
    }
  })

  it('the .gladmusic schema files are published, each with its own address', () => {
    for (const file of GLADMUSIC_SCHEMA_FILES) {
      const published = JSON.parse(siteMetaFiles(SITE)[file]!)
      expect(published.$id).toBe(SITE + file)
      expect(published.properties.schema).toEqual({ const: 2 })
    }
  })

  withTemplates(
    'the schema accepts real templates as .glad files, as the reader does',
    async () => {
      expect(sample.length).toBeGreaterThanOrEqual(45)
      for (const name of sample) {
        const file = templateFile(name)
        expect(validate(file), `${name}: ${errors}`).toBe(true)
        expect(await opens(file), name).toBe(true)
      }
    },
  )

  withTemplates('the schema rejects broken files, as the reader does', async () => {
    const good = templateFile(sample[0]!)
    const document = good['document.json'] as Record<string, unknown>
    const pagePath = `pages/${(document.pages as string[])[0]}.json`
    const page = good[pagePath] as Record<string, unknown>
    const withDocument = (changes: unknown) => ({ ...good, 'document.json': changes })
    const withPage = (changes: Record<string, unknown>) => ({
      ...good,
      [pagePath]: { ...page, ...changes },
    })
    const element = (props: Record<string, unknown>) =>
      withPage({ elements: [{ id: 'e', x: 0, y: 0, width: 10, height: 10, ...props }] })
    const broken: [string, GladFiles][] = [
      ['an array', withDocument([document])],
      ['no schema', withDocument({ ...document, schema: undefined })],
      ['schema 2', withDocument({ ...document, schema: 2 })],
      ['no name', withDocument({ ...document, name: 7 })],
      ['zero width', withDocument({ ...document, width: 0 })],
      ['no pages', withDocument({ ...document, pages: [] })],
      ['a page listed as a path', withDocument({ ...document, pages: ['../x'] })],
      ['an unknown document field', withDocument({ ...document, sparkle: 1 })],
      ['an unknown app field', withDocument({ ...document, app: { sparkle: 1 } })],
      ['a page without id', withPage({ id: 1 })],
      ['a page without background', withPage({ background: null })],
      ['an unknown page field', withPage({ sparkle: 1 })],
      // an unknown type is kept (glad.md, Element types added later); its base
      // fields are still checked
      ['an unknown element type with a text width', element({ type: 'video', width: '1' })],
      ['an element without x', element({ type: 'text', x: undefined })],
      ['an element at infinity', element({ type: 'text', x: '__inf__' })],
      ['a group without children', element({ type: 'group' })],
      ['a bad child', element({ type: 'group', children: [{ type: 'text' }] })],
      ['a table without columns', element({ type: 'table', columns: [], rows: [{ height: 1 }] })],
      ['a table row without height', element({ type: 'table', columns: [10], rows: [{}] })],
      [
        'remote media',
        element({
          type: 'media',
          kind: 'video',
          src: 'https://x.test/a.mp4',
          mimeType: 'video/mp4',
        }),
      ],
      [
        'a chart without series',
        element({ type: 'chart', chart: { type: 'column', categories: [], series: [] } }),
      ],
      [
        'an unknown chart',
        element({ type: 'chart', chart: { type: 'radar3d', categories: [], series: [{}] } }),
      ],
    ]
    for (const [what, file] of broken) {
      // 1e999 is Infinity, which JSON text cannot otherwise hold
      const text = JSON.stringify(file).replace('"__inf__"', '1e999')
      const value = JSON.parse(text)
      expect(validate(value), what).toBe(false)
      const entries = new Map(
        Object.entries(file).map(([path, v]) => [
          path,
          strToU8(JSON.stringify(v).replace('"__inf__"', '1e999')),
        ]),
      )
      await expect(readGladEntries(entries), what).rejects.toThrow()
    }
    // and the media pattern reads data URLs in any case, as the reader's expression does
    const pattern = new RegExp(flaglessPattern(GLAD_MEDIA_SRC), 'u')
    for (const src of [
      'data:video/mp4;base64,AAAA',
      'DATA:Video/MP4;BASE64,AAAA',
      'data:audio/mpeg;codecs=mp3;base64,',
      'blob:https://gladoffice.com/1',
      'BLOB:x',
      'data:image/png;base64,AAAA',
      'https://x.test/a.mp4',
      'data:video/mp4,AAAA',
    ])
      expect(pattern.test(src), src).toBe(GLAD_MEDIA_SRC.test(src))
  })

  withTemplates(
    'a damaged template the schema accepts opens with nothing reset',
    async () => {
      // a seeded walk: each case damages one value of a real template's files
      let seed = 7
      const random = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31
        return seed % n
      }
      const damage = [undefined, null, 'x', [], {}, 0, -1, 1.5, true]
      const disagreements: string[] = []
      const verdicts = { opens: 0, refused: 0, related: 0 }
      for (const name of sample.slice(0, 20)) {
        const file = templateFile(name)
        const paths: (string | number)[][] = []
        const walk = (value: unknown, path: (string | number)[]) => {
          if (!value || typeof value !== 'object' || path.length > 7) return
          for (const [key, child] of Object.entries(value)) {
            const at = [...path, Array.isArray(value) ? Number(key) : key]
            // a whole file, or the page list that names the files, is a matter between
            // files, which a schema of one file cannot see
            if (at[0] === 'document.json' && at[1] === 'pages') continue
            if (at.length > 1) paths.push(at)
            walk(child, at)
          }
        }
        walk(file, [])
        for (let n = 0; n < 40; n++) {
          const path = paths[random(paths.length)]!
          const copy = structuredClone(file) as Record<string | number, unknown>
          let parent = copy as Record<string | number, unknown>
          for (const key of path.slice(0, -1))
            parent = parent[key] as Record<string | number, unknown>
          const last = path.at(-1)!
          const value = damage[random(damage.length)]
          if (value === undefined && !Array.isArray(parent)) delete parent[last]
          else parent[last] = value === undefined ? null : value
          const valid = validate(JSON.parse(JSON.stringify(copy)))
          verdicts[valid ? 'opens' : 'refused']++
          // the schema may be stricter than the reader (a field typed by the model the reader keeps)
          if (!valid) continue
          const resets = await resetsOf(copy)
          if (resets?.length === 0) continue
          if (resets && runsAgainstText(copy, path, resets)) verdicts.related++
          else disagreements.push(`${name} ${path.join('.')} = ${JSON.stringify(value)}`)
        }
      }
      expect(disagreements).toEqual([])
      // both answers come up, so the walk reaches the gate and the values past it
      expect(verdicts.refused).toBeGreaterThan(50)
      expect(verdicts.opens).toBeGreaterThan(50)
    },
    60_000,
  )
})

describe('head tags', () => {
  const meta = (html: string, key: string) =>
    [...html.matchAll(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`, 'g'))].map(
      (m) => m[1]!,
    )
  const ogLocale = (lang: (typeof LANGS)[number]) => htmlLang(lang).replace('-', '_')
  const appHtml = () => {
    const hook = siteMeta({ siteUrl: SITE }).transformIndexHtml as {
      handler: (html: string, context: { path: string }) => string
    }
    return hook.handler(readFileSync(resolve('index.html'), 'utf8'), { path: '/index.html' })
  }
  const expectSocial = (html: string, at: string, url: string, lang: (typeof LANGS)[number]) => {
    const title = meta(html, 'og:title')
    const description = meta(html, 'description')
    expect(title, at).toHaveLength(1)
    expect(description, at).toHaveLength(1)
    expect(description[0], at).toBeTruthy()
    expect(html, at).toContain(`<link rel="canonical" href="${url}">`)
    expect(meta(html, 'og:url'), at).toEqual([url])
    expect(meta(html, 'og:type'), at).toEqual(['website'])
    expect(meta(html, 'og:site_name'), at).toEqual(['GladOffice'])
    expect(meta(html, 'og:description'), at).toEqual(description)
    expect(meta(html, 'og:locale'), at).toEqual([ogLocale(lang)])
    expect(meta(html, 'og:image'), at).toEqual([`${SITE}og-image.png`])
    expect(meta(html, 'og:image:width'), at).toEqual(['1200'])
    expect(meta(html, 'og:image:height'), at).toEqual(['630'])
    expect(meta(html, 'og:image:alt'), at).toEqual(['GladOffice'])
    expect(meta(html, 'twitter:card'), at).toEqual(['summary_large_image'])
    expect(meta(html, 'twitter:title'), at).toEqual(title)
    expect(meta(html, 'twitter:description'), at).toEqual(description)
    expect(meta(html, 'twitter:image'), at).toEqual([`${SITE}og-image.png`])
    expect(meta(html, 'twitter:image:alt'), at).toEqual(['GladOffice'])
    expect(html.indexOf('og:image'), at).toBeLessThan(html.indexOf('</head>'))
  }

  it('the app page has description, canonical and social tags', () => {
    const html = appHtml()
    expectSocial(html, 'index.html', SITE, 'en')
    expect(meta(html, 'og:title')).toEqual([html.match(/<title>([^<]*)<\/title>/)![1]])
    expect(meta(html, 'og:locale:alternate')).toEqual(
      LANGS.filter((lang) => lang !== 'en').map(ogLocale),
    )
    // one address for every language: no hreflang
    expect(html.slice(0, html.indexOf('</head>'))).not.toMatch(/hreflang/)
    // nothing is written twice by hand
    expect(meta(html, 'og:description')).toHaveLength(1)
  })

  it('every static page has canonical, hreflang, Open Graph and Twitter tags in its language', () => {
    const langs = siteLangs()
    for (const [file, html] of Object.entries(pageFiles)) {
      const path = file.replace(/\.html$/, '')
      const lang = (file.includes('/') ? file.split('/')[0] : 'en') as (typeof LANGS)[number]
      const page = path.split('/').pop() as SitePage
      const strings = SITE_DICTIONARIES[lang]!
      expectSocial(html, file, SITE + path, lang)
      expect(html, file).toContain(
        `<meta name="description" content="${strings[`${page}Description`].replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`,
      )
      // titles name the brand through {brand}; the page's head text carries the plain name
      expect(meta(html, 'og:title')[0], file).toContain(
        strings[`${page}Title`].replace('{brand}', 'GladOffice').replace(/&/g, '&amp;'),
      )
      expect(meta(html, 'og:locale:alternate'), file).toEqual(
        langs.filter((other) => other !== lang).map(ogLocale),
      )
      for (const other of langs)
        expect(html, file).toContain(
          `<link rel="alternate" hreflang="${hreflang(other)}" href="${SITE}${sitePagePath(page, other, langs)}">`,
        )
      expect(html, file).toContain(
        `<link rel="alternate" hreflang="x-default" href="${SITE}${page}">`,
      )
      expect(html, file).not.toContain('name="robots"')
    }
  })

  it("the app page's description is the app's, and every About page has its own, in its language", () => {
    expect(meta(appHtml(), 'description')).toEqual([escapeMarkup(APP_DESCRIPTION)])
    // each About page's head holds its dictionary's text: the static page test above
    const own = siteLangs().map((lang) => SITE_DICTIONARIES[lang]!.aboutDescription)
    expect(new Set([APP_DESCRIPTION, ...own]).size).toBe(own.length + 1)
  })

  it('without JavaScript the app page links the other pages of the site', () => {
    const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(appHtml())![1]!
    expect([...noscript.matchAll(/href="\.\/([^"]*)"/g)].map((m) => m[1]).sort()).toEqual(
      ['about', 'docs', 'help', 'licenses', 'privacy', 'styles/'].sort(),
    )
  })

  it('the app page and the static pages pass the head audit together', () => {
    const files = { 'index.html': withAppTheme(appHtml()), ...pageFiles }
    const pages = Object.entries(files).map(([file, html]) => readPage(servedPath(file)!, html))
    const locs = [...sitemapXml(SITE).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!)
    const errors = siteErrors({
      pages,
      sitemaps: { 'sitemap-app.xml': locs },
      // the host redirects an address with `.html` to the one without
      follow: (path) => (path.endsWith('.html') ? 'redirects' : undefined),
    })
    expect(errors).toEqual([])
  })

  it("the install manifest and the JSON-LD carry the app page's description", () => {
    const english = APP_DESCRIPTION
    // a static file in public/, copied into the build as it is
    const manifest = JSON.parse(readFileSync(resolve('public/manifest.webmanifest'), 'utf8')) as {
      description: string
    }
    expect(manifest.description).toBe(english)
    expect(siteJsonLd(SITE).description).toBe(english)
  })

  it('404 pages are not indexed', async () => {
    for (const [file, html] of Object.entries(
      await notFoundFiles({ version: '1.0.0', siteUrl: SITE }),
    )) {
      expect(html, file).toContain('<meta name="robots" content="noindex">')
      const head = html.slice(0, html.indexOf('</head>'))
      expect(head, file).not.toMatch(/rel="canonical"|hreflang|property="og:|name="twitter:/)
    }
  })

  it('every helper page of the build is noindex and in no sitemap', () => {
    // every HTML entry of the build, every page in public/ and the converter's frame
    const entries = [
      ...readFileSync(resolve('vite.config.ts'), 'utf8').matchAll(
        /resolve\(appRoot, '([^']+\.html)'\)/g,
      ),
    ].map((match) => match[1]!)
    expect(entries).toContain('index.html')
    const helpers = [
      ...entries.filter((file) => file !== 'index.html'),
      ...readdirSync(resolve('public'))
        .filter((file) => file.endsWith('.html'))
        .map((file) => `public/${file}`),
      '../../tools/lo-wasm/runtime/runner.html',
    ]
    expect(helpers).toEqual(expect.arrayContaining(['editor.html']))
    const sitemap = sitemapXml(SITE)
    for (const file of helpers) {
      const html = readFileSync(resolve(file), 'utf8')
      expect(html, file).toMatch(/<meta name="robots" content="noindex"\s*\/?>/)
      expect(html, file).not.toMatch(/rel="canonical"|property="og:|name="twitter:/)
      const name = file
        .split('/')
        .at(-1)!
        .replace(/\.html$/, '')
      expect(sitemap, file).not.toMatch(new RegExp(`/${name}(?:\\.html)?<`))
    }
  })

  it('the social image is 1200 x 630 and absolute from the site URL', () => {
    const png = readFileSync(resolve('public/og-image.png'))
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    expect(OG_IMAGE).toMatchObject({ width: 1200, height: 630 })
    expect(OG_IMAGE.url('https://example.test/')).toBe('https://example.test/og-image.png')
    expect(siteJsonLd(SITE).image).toBe(OG_IMAGE.url(SITE))
    // the source page names no production address of its own
    expect(readFileSync(resolve('index.html'), 'utf8')).not.toContain('https://')
  })
})
