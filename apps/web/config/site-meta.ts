// SPDX-License-Identifier: Apache-2.0
/**
 * Machine-readable site metadata (docs/spec/architecture.md, Site metadata): the
 * home page's JSON-LD, the sitemaps and the JSON Schemas of `.glad`, `.gladmusic`, `.gladdoc`,
 * `.gladsheet` and `.gladaudio`, all made at build time from the code they describe, and `llms.txt` with
 * the build's version and counts. `agents.md` is a plain file in `public/`.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OutputBundle } from 'rollup'
import type { Plugin } from 'vite'
// relative: the config bundle externalizes workspace packages, and Node cannot load their .ts
import { LANGS, type Lang } from '../../../packages/i18n/src/index'
// the schemas as data (tools/gen-glad-schema.ts, tools/gen-gladmusic-schema.ts): their code
// reaches packages Node cannot load
import GLAD_SCHEMA from '../../../packages/artboard/src/export/glad-schema.json'
import GLADMUSIC_SCHEMA from '../../../packages/music-core/src/file-schema.json'
// no imports of their own: Node loads it as it is
import { FILE_MINOR, FILE_SCHEMA } from '../../../packages/music-core/src/file-version'
// no imports of their own: Node loads them as they are
import { GLADDOC_MINOR, GLADDOC_SCHEMA } from '../../../packages/gladdoc/src/fields'
import { gladdocSchema } from '../../../packages/gladdoc/src/schema'
import { GLADSHEET_MINOR, GLADSHEET_SCHEMA } from '../../../packages/gladsheet/src/fields'
import { GLAD_MINOR, GLAD_SCHEMA_VERSION } from '../../../packages/artboard/src/export/glad-version'
import { gladsheetSchema } from '../../../packages/gladsheet/src/schema'
import { GLADAUDIO_MINOR, GLADAUDIO_SCHEMA } from '../../../packages/audio-core/src/project-fields'
import {
  GLADSOUND_MINOR,
  GLADSOUND_SCHEMA,
} from '../../../packages/music-core/src/sfx/sound-fields'
import { gladsoundSchema } from '../../../packages/music-core/src/sfx/sound-schema'
import { gladaudioSchema } from '../../../packages/audio-core/src/project-schema'
import { METADATA_JSON_SCHEMA } from '../../../packages/gladformat/src/metadata'
import { TRANSLATE_LANGUAGES } from '../../../packages/i18n/src/translate-languages'
import { isVideoCategory } from '../../../packages/platform/src/video-categories'
import { helpSitePath, sitePagePath, stylesSitePath } from '../src/site-links'
import { APP_DESCRIPTION } from '../site/en'
import { featureVideo } from './build-env'
import {
  DEFAULT_SITE_URL,
  headTags,
  hreflang,
  lowPriorityScripts,
  OG_IMAGE,
  SITE_PAGES,
  siteLangs,
} from './site-pages'
import { sitemapIndexXml } from './sitemap-index'
import { escapeMarkup } from '../../../packages/platform/src/escape'

/**
 * a published schema's files: the current one, and the same pinned to its version as
 * `<name>-<major>.<minor>.json` (docs/format/README.md, What these descriptions are)
 */
const schemaFiles = (name: string, major: number, minor: number) => [
  `schema/${name}.json`,
  `schema/${name}-${major}.${minor}.json`,
]

/** 6.0 was published: its address stays, with this schema, as a minor only adds fields */
export const GLAD_SCHEMA_FILES = [
  ...schemaFiles('glad', GLAD_SCHEMA_VERSION, GLAD_MINOR),
  'schema/glad-6.0.json',
]

/** a schema kept as data, with the file's own address as its id (as `gladSchema(id)`) */
const withId = <T extends { $schema: string }>(schema: T, siteUrl: string, file: string) => {
  const { $schema, ...rest } = schema
  return { $schema, $id: siteUrl + file, ...rest }
}

/** the schema a published `.glad` file holds, with the file's own address as its id */
export const gladSchemaFile = (siteUrl: string, file: string): Record<string, unknown> =>
  withId(GLAD_SCHEMA, siteUrl, file)

/** the `.gladmusic` envelope's schema: the current version, and pinned */
export const GLADMUSIC_SCHEMA_FILES = schemaFiles('gladmusic', FILE_SCHEMA, FILE_MINOR)

/** the envelope schemas of the git-friendly formats: the current file and one pinned to the version */
const ENVELOPE_SCHEMAS = [
  [
    'gladdoc',
    GLADDOC_SCHEMA,
    GLADDOC_MINOR,
    (id: string) => gladdocSchema(id, METADATA_JSON_SCHEMA),
  ],
  [
    'gladsheet',
    GLADSHEET_SCHEMA,
    GLADSHEET_MINOR,
    (id: string) => gladsheetSchema(id, METADATA_JSON_SCHEMA),
  ],
  [
    'gladaudio',
    GLADAUDIO_SCHEMA,
    GLADAUDIO_MINOR,
    (id: string) => gladaudioSchema(id, METADATA_JSON_SCHEMA),
  ],
  [
    'gladsound',
    GLADSOUND_SCHEMA,
    GLADSOUND_MINOR,
    (id: string) => gladsoundSchema(id, METADATA_JSON_SCHEMA),
  ],
] as const
export const ENVELOPE_SCHEMA_FILES = ENVELOPE_SCHEMAS.flatMap(([name, major, minor]) =>
  schemaFiles(name, major, minor),
)

/** the schema a published envelope file holds */
export const envelopeSchemaFile = (siteUrl: string, file: string): Record<string, unknown> =>
  ENVELOPE_SCHEMAS.find(([name]) => file.startsWith(`schema/${name}`))![3](siteUrl + file)

/** what this build's libraries hold, from their generated files, down to the full hundred */
export function libraryCounts(withVideo = featureVideo) {
  const read = (file: string) =>
    JSON.parse(readFileSync(resolve('../../packages/templates/src', file), 'utf8'))
  const hundreds = (n: number) => (Math.floor(n / 100) * 100).toLocaleString('en')
  // a column of the catalogue: its values, and each template's place among them
  const { v, i } = read('index.json').category as { v: string[]; i: number[] }
  return {
    // as `shownLibrary` (src/template-counts.ts), which the config cannot load
    templates: hundreds(i.filter((at) => withVideo || !isVideoCategory(v[at]!)).length),
    styles: hundreds(read('counts.json').styles),
  }
}
// once: the development server makes every file of siteMetaFiles for each request
let counts: ReturnType<typeof libraryCounts> | undefined
const buildCounts = () => (counts ??= libraryCounts())

/** `[French](…/fr/about), [German](…)`: a page in each language but English */
const languageLinks = (langs: Lang[], path: (lang: Lang) => string) =>
  langs
    .filter((lang) => lang !== 'en')
    .map((lang) => {
      const { english } = TRANSLATE_LANGUAGES.find((l) => l.lang === lang)!
      return `[${english}](${DEFAULT_SITE_URL}${path(lang)})`
    })
    .join(', ')

/** `site/llms.txt` with this build's version, counts and languages */
function llmsText(): string {
  const { version } = JSON.parse(readFileSync(resolve('../../package.json'), 'utf8')) as {
    version: string
  }
  const pages = siteLangs()
  const values: Record<string, string> = {
    version,
    ...buildCounts(),
    aboutLanguages: languageLinks(pages, (lang) => sitePagePath('about', lang, pages)),
    privacyLanguages: languageLinks(pages, (lang) => sitePagePath('privacy', lang, pages)),
    stylesLanguages: languageLinks([...LANGS], stylesSitePath),
    helpLanguages: languageLinks([...LANGS], helpSitePath),
  }
  return readFileSync(resolve('site/llms.txt'), 'utf8').replace(
    /\{(\w+)\}/g,
    (whole, key: string) => values[key] ?? whole,
  )
}

/** what the home page says about the app to search engines (schema.org) */
export function siteJsonLd(siteUrl: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'GladOffice',
    url: siteUrl,
    description: APP_DESCRIPTION,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Any (web browser)',
    browserRequirements: 'Requires JavaScript and a current web browser.',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    isAccessibleForFree: true,
    license: `${siteUrl}licenses/LICENSE`,
    inLanguage: LANGS.map(hreflang),
    image: OG_IMAGE.url(siteUrl),
    featureList: [
      'Word documents: docx, doc, odt, rtf',
      'Spreadsheets: xlsx, xls, csv, ods',
      'Presentations: pptx, ppt, odp',
      'PDF viewing, editing and conversion to Word, PowerPoint and Excel',
      'Designs, websites and mobile app mockups (.glad)',
      'Video: animated and motion-graphics videos, MP4 export',
      'Image editing: layers, selections, healing, background removal, text recognition (OCR)',
      'SVG vector drawing',
      'Music scores: compose and arrange, MusicXML and MIDI',
      'Audio: record, cut and clean up, MP3 and WAV',
      'Code and Markdown',
      'File viewers (e-books, archives, fonts, email and more) and batch conversion',
      `Over ${buildCounts().templates} templates, plus built-in pictures, vector assets, music and sound effects`,
      `Interface in ${LANGS.length} languages`,
      'No account and no tracking; files stay on your device',
      'Works offline once installed',
      'Optional AI with your own Anthropic, OpenAI, Gemini or OpenAI-compatible key, or your own AI agent through MCP or the command line',
    ],
  }
}

/**
 * The app page's head tags: one address for every language (hash routes), so no
 * `hreflang`; its title is `index.html`'s own `<title>`.
 */
function appHeadTags(siteUrl: string, html: string): string {
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? 'GladOffice'
  return headTags({
    siteUrl,
    path: '',
    title: title.replace(/&amp;/g, '&'),
    // one head serves every language
    description: APP_DESCRIPTION,
    lang: 'en',
    langs: LANGS,
  })
}

/** the JSON-LD as a script element; `<` is escaped so no text can close the element */
export function jsonLdScript(siteUrl: string): string {
  const json = JSON.stringify(siteJsonLd(siteUrl), null, 2).replace(/</g, '\\u003c')
  return `<script type="application/ld+json">\n${json}\n</script>`
}

/** `sitemap-app.xml`: the app and every site page, each page with its language alternates */
export function sitemapXml(siteUrl: string, langs = siteLangs()): string {
  const url = (loc: string, alternates = '') =>
    `  <url>\n    <loc>${escapeMarkup(siteUrl + loc)}</loc>\n${alternates}  </url>\n`
  const entries = [url('')]
  for (const page of SITE_PAGES) {
    const alternates = [
      ...langs.map((lang) => [hreflang(lang), sitePagePath(page, lang, langs)] as const),
      ['x-default', page] as const,
    ]
      .map(
        ([code, path]) =>
          `    <xhtml:link rel="alternate" hreflang="${code}" href="${escapeMarkup(siteUrl + path)}"/>\n`,
      )
      .join('')
    for (const lang of langs) entries.push(url(sitePagePath(page, lang, langs), alternates))
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('')}</urlset>
`
}

/** the generated files: output path → text */
export function siteMetaFiles(siteUrl: string): Record<string, string> {
  return {
    // an index: the app's sitemap, and the style, Help and docs sites' (tools/sitemap-index.mjs)
    'sitemap.xml': sitemapIndexXml(siteUrl, ['sitemap-app.xml']),
    'sitemap-app.xml': sitemapXml(siteUrl),
    'llms.txt': llmsText(),
    // llms.txt, then agents.md, in one file for agents that read one (the build and the
    // tests run in apps/web)
    'llms-full.txt': `${llmsText()}\n---\n\n${readFileSync(resolve('public/agents.md'), 'utf8')}`,
    ...Object.fromEntries(
      GLAD_SCHEMA_FILES.map((file) => [
        file,
        `${JSON.stringify(gladSchemaFile(siteUrl, file), null, 2)}\n`,
      ]),
    ),
    ...Object.fromEntries(
      GLADMUSIC_SCHEMA_FILES.map((file) => [
        file,
        `${JSON.stringify(withId(GLADMUSIC_SCHEMA, siteUrl, file), null, 2)}\n`,
      ]),
    ),
    ...Object.fromEntries(
      ENVELOPE_SCHEMA_FILES.map((file) => [
        file,
        `${JSON.stringify(envelopeSchemaFile(siteUrl, file), null, 2)}\n`,
      ]),
    ),
  }
}

/**
 * The built page with a preload of Inter's Latin slice ahead of its scripts and CSS, so the
 * UI's first paint already has it (docs/spec/shell.md, One UI font); the other slices load
 * only for the text that needs them.
 */
function withUiFontPreload(html: string, bundle: OutputBundle | undefined): string {
  const font = Object.values(bundle ?? {}).find(
    (file) => file.type === 'asset' && file.names.includes('Inter-latin.woff2'),
  )
  if (!font) return html
  const at = html.search(/<script type="module"|<link rel="stylesheet"|<\/head>/)
  // crossorigin: fonts are fetched in CORS mode, and a preload without it is fetched twice
  const tag = `<link rel="preload" href="./${font.fileName}" as="font" type="font/woff2" crossorigin>`
  return html.slice(0, at) + tag + html.slice(at)
}

/**
 * Adds the JSON-LD to the home page, lowers its scripts' priority (site-pages.ts), preloads the
 * UI font on the app's pages, emits the files, and serves them in dev.
 */
export function siteMeta(options: { siteUrl: string }): Plugin {
  return {
    name: 'gladoffice-site-meta',
    transformIndexHtml: {
      order: 'post',
      handler(rawHtml, context) {
        const html = withUiFontPreload(rawHtml, context.bundle)
        if (!/(^|\/)index\.html$/.test(context.path)) return html
        return lowPriorityScripts(
          html.replace(
            '</head>',
            `${appHeadTags(options.siteUrl, html)}\n${jsonLdScript(options.siteUrl)}\n</head>`,
          ),
        )
      },
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const text = siteMetaFiles(options.siteUrl)[pathname.slice(1)]
        if (text === undefined) return next()
        response.setHeader(
          'Content-Type',
          pathname.endsWith('.xml')
            ? 'application/xml; charset=utf-8'
            : pathname.endsWith('.txt')
              ? 'text/plain; charset=utf-8'
              : 'application/schema+json',
        )
        response.end(text)
      })
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(siteMetaFiles(options.siteUrl)))
        this.emitFile({ type: 'asset', fileName, source })
    },
  }
}
