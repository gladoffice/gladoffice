// SPDX-License-Identifier: Apache-2.0
// Site metadata (docs/spec/architecture.md, Site metadata): JSON-LD, sitemap, llms.txt,
// agents.md and the .glad JSON Schema.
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
import { checkDesign } from '../../../packages/artboard/src/agent/validate'
import { SHAPES } from '../../../packages/artboard/src/data/shapes'
import { docKindFor } from '../../../packages/artboard/src/utils/pages'
import fontManifest from '@gladoffice/fonts/hosted/manifest.json'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import {
  DEFAULT_SITE_URL,
  hreflang,
  notFoundFiles,
  OG_IMAGE,
  siteLangs,
  sitePageFiles,
} from '../config/site-pages'
import { SITE_DICTIONARIES } from '../site'
import { sitePagePath, type SitePage } from '../src/site-links'
import {
  GLAD_SCHEMA_FILES,
  gladSchemaFile,
  jsonLdScript,
  siteJsonLd,
  siteMeta,
  siteMetaFiles,
  sitemapXml,
} from '../config/site-meta'
import { sitemapIndexXml } from '../config/sitemap-index'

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
    // other pages keep their head as it is
    expect(hook.handler('<head></head>', { path: '/editor.html' })).toBe('<head></head>')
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

  it("the sitemap index lists the app's sitemap and the style and Knowledge sitemaps present", () => {
    const sitemaps = (xml: string) =>
      [...xml.matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/g)].map((m) => m[1])
    expect(siteMetaFiles(SITE)['sitemap.xml']).toMatch(/^<\?xml[^]*<sitemapindex /)
    // the build alone: the app's sitemap
    expect(sitemaps(siteMetaFiles(SITE)['sitemap.xml']!)).toEqual([`${SITE}sitemap-app.xml`])
    // with the style and Knowledge sites (tools/sitemap-index.mjs): one per language of each
    expect(
      sitemaps(
        sitemapIndexXml(SITE, [
          'sitemap-styles-zh-TW.xml',
          'sitemap-app.xml',
          'sitemap-styles-en.xml',
          'sitemap-knowledge-en.xml',
          'sitemap.xml',
          'robots.txt',
        ]),
      ),
    ).toEqual([
      `${SITE}sitemap-app.xml`,
      `${SITE}sitemap-knowledge-en.xml`,
      `${SITE}sitemap-styles-en.xml`,
      `${SITE}sitemap-styles-zh-TW.xml`,
    ])
  })

  it('robots.txt names the sitemap', () => {
    expect(readFileSync(resolve('public/robots.txt'), 'utf8')).toContain(
      'Sitemap: https://gladoffice.com/sitemap.xml',
    )
  })

  it('serves llms.txt, agents.md and the schema with their types', () => {
    const rules = parseStaticHeaders(readFileSync(resolve('public/_headers'), 'utf8'))
    expect(headersForPath(rules, '/llms.txt')['Content-Type']).toBe('text/plain; charset=utf-8')
    expect(headersForPath(rules, '/agents.md')['Content-Type']).toBe('text/markdown; charset=utf-8')
    for (const file of GLAD_SCHEMA_FILES)
      expect(headersForPath(rules, `/${file}`)['Content-Type']).toBe('application/schema+json')
  })
})

describe('llms.txt', () => {
  const text = readFileSync(resolve('public/llms.txt'), 'utf8')
  it('llms.txt has a title, a summary and links only to pages the site has', () => {
    expect(text.startsWith('# GladOffice\n\n> ')).toBe(true)
    const own = new Set([
      '',
      ...Object.keys(pageFiles).map((file) => file.replace(/\.html$/, '')),
      ...Object.keys(siteMetaFiles(SITE)),
      ...readdirSync(resolve('public')),
      // copied and generated by the build (vite.config.ts)
      'licenses/LICENSE',
      'licenses/THIRD-PARTY-NOTICES.txt',
      // the style site, deployed beside the app (docs/spec/styles-site.md)
      ...['', 'fr/', 'zh/', 'zh-TW/', 'de/', 'es/', 'ja/', 'ko/', 'pt/', 'it/'].map(
        (lang) => `styles/${lang}`,
      ),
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
const opens = async (files: GladFiles) => {
  const entries = new Map(
    Object.entries(files).map(([path, value]) => [path, strToU8(JSON.stringify(value))]),
  )
  return readGladEntries(entries).then(
    () => true,
    () => false,
  )
}

const CAMERA = { azimuth: 0, elevation: 0, distance: 3, fov: 45, target: [0, 0, 0] }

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
    for (const file of GLAD_SCHEMA_FILES) {
      const published = JSON.parse(siteMetaFiles(SITE)[file]!)
      expect(published.$id).toBe(SITE + file)
      expect(published).toEqual(gladSchemaFile(SITE, file))
    }
  })

  withTemplates('the schema accepts real templates as .glad files, as the reader does', async () => {
    expect(sample.length).toBeGreaterThanOrEqual(45)
    for (const name of sample) {
      const file = templateFile(name)
      expect(validate(file), `${name}: ${errors}`).toBe(true)
      expect(await opens(file), name).toBe(true)
    }
  })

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
      ['an unknown element type', element({ type: 'video' })],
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
    'the schema and the reader agree on damaged templates',
    async () => {
      // a seeded walk: each case damages one value of a real template's files
      let seed = 7
      const random = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31
        return seed % n
      }
      const damage = [undefined, null, 'x', [], {}, 0, -1, 1.5, true]
      const disagreements: string[] = []
      const verdicts = { opens: 0, refused: 0 }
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
          if (valid !== (await opens(copy)))
            disagreements.push(`${name} ${path.join('.')} = ${JSON.stringify(value)}`)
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

describe('agents.md', () => {
  const text = readFileSync(resolve('public/agents.md'), 'utf8')
  const examples = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]!)
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  const validate = ajv.compile(gladSchema())

  it('every agents.md example opens, and each full example passes the validator', () => {
    expect(examples.length).toBe(5)
    for (const example of examples) {
      const doc = parseGladOfficeFile(example)
      expect(validate(JSON.parse(example)), ajv.errorsText(validate.errors)).toBe(true)
      if (!/"kind"/.test(example)) continue
      expect(checkDesign(doc).errors, doc.name).toEqual([])
    }
    const kinds = examples.map((example) => JSON.parse(example).kind)
    expect(kinds).toEqual(['design', 'deck', 'site', 'app', undefined])
  })

  it("agents.md groups place their children in the group's own coordinates", () => {
    type El = { x: number; y: number; width: number; height: number; children?: El[] }
    const groups: El[] = []
    const walk = (els: El[]) =>
      els.forEach((el) => (el.children ? (groups.push(el), walk(el.children)) : undefined))
    for (const example of examples)
      for (const page of (JSON.parse(example).pages ?? []) as { elements: El[] }[])
        walk(page.elements)
    expect(groups.length).toBeGreaterThan(0)
    // the canvas draws a child at the group's position plus its own: it must lie in the box
    for (const g of groups)
      for (const c of g.children!) {
        expect(c.x).toBeGreaterThanOrEqual(0)
        expect(c.y).toBeGreaterThanOrEqual(0)
        expect(c.x + c.width).toBeLessThanOrEqual(g.width)
        expect(c.y + c.height).toBeLessThanOrEqual(g.height)
      }
    expect(text).toMatch(/children[^.]*relative to the group/i)
  })

  it('the shortest agents.md file opens with the defaults it names', () => {
    const doc = parseGladOfficeFile(examples.at(-1)!)
    expect(doc.pages[0]!.elements[0]).toMatchObject({
      fontFamily: 'Inter',
      fontWeight: 400,
      color: '#000000',
      lineHeight: 1.25,
      letterSpacing: 0,
      rotation: 0,
      opacity: 1,
    })
  })

  it('agents.md names only fonts, shapes, effects and transitions GladOffice has', () => {
    const ticks = (from: string, to: string) => {
      const part = text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)))
      return [...part.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)
    }
    const families = (fontManifest as { families: Record<string, unknown> }).families
    const fonts = ticks('Safe choices:', 'A family that')
    expect(fonts.length).toBeGreaterThan(8)
    for (const font of fonts) expect(families[font], font).toBeDefined()
    const shapes = ticks('`shapeId` (', 'and more').slice(1)
    expect(shapes.length).toBeGreaterThan(5)
    const ids = new Set(SHAPES.map((shape) => shape.id))
    for (const shape of shapes) expect(ids.has(shape), shape).toBe(true)
    // an effect or a transition the reader does not know would be dropped on opening
    const effects = ticks('Entrance\neffects:', 'An effect')
    const transitions = ticks("a slide's transition: `{", '|\n')
      .slice(1)
      .filter((word) => /^[a-z-]+$/.test(word))
    expect(effects.length).toBeGreaterThan(5)
    expect(transitions.length).toBeGreaterThan(5)
    const deck = JSON.parse(examples[1]!)
    const body = deck.pages[1].elements[1]
    deck.pages = [
      ...effects.map((effect, n) => ({
        id: `e${n}`,
        background: '#ffffff',
        elements: [{ ...body, animation: { ...body.animation, effect } }],
      })),
      ...transitions.map((effect, n) => ({
        id: `t${n}`,
        background: '#ffffff',
        transition: { effect, duration: 500 },
        elements: [],
      })),
    ]
    const doc = parseGladOfficeFile(JSON.stringify(deck))
    expect(
      doc.pages.map((page) => page.elements[0]?.animation?.effect ?? page.transition?.effect),
    ).toEqual([...effects, ...transitions])
  })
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
    expect(helpers).toEqual(
      expect.arrayContaining([
        'editor.html',
        'html2docx.html',
      ]),
    )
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
