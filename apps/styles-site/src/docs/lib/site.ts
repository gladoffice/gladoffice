// SPDX-License-Identifier: Apache-2.0
/**
 * What the developer docs' pages read (docs/spec/docs-site.md): the sources that
 * scripts/docs-data.ts gathered into .cache/docs.json, the delivered translations and the
 * addresses of this build (build-time variables, production defaults).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocsData } from './data'
import { docsPages, pageDescription, pageHeadTitle, renderPage, type DocsPage } from './model'
import { isDelivered, translator, type Translations } from './translations'
import { DICTIONARIES, docsStrings } from '../i18n/strings'
import { shareLogo } from '../../help/lib/chrome-files.mjs'
import { docsScriptPath } from './assets.mjs'
import { SITE_LANGS } from '../../lib/types'

const DATA = JSON.parse(
  readFileSync(join(process.cwd(), '.cache', 'docs.json'), 'utf8'),
) as DocsData

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback
const slash = (url: string) => (url.endsWith('/') ? url : `${url}/`)
/** the main site's origin, which the docs share */
const SITE_URL = slash(env('GLADOFFICE_SITE_URL', 'https://gladoffice.com/'))
/** a path of this origin as a production address */
export const absolute = (path: string) => new URL(path, SITE_URL).href

/** the delivered translations: `content/<lang>/<page>.json` */
const files = import.meta.glob<Record<string, string>>('../content/*/*.json', {
  eager: true,
  import: 'default',
})
export const TRANSLATIONS: Translations = {}
for (const [path, units] of Object.entries(files)) {
  const [, lang, file] = /^\.\.\/content\/([^/]+)\/([^/]+)\.json$/.exec(path) ?? []
  if (lang && file) (TRANSLATIONS[lang] ??= {})[file] = units
}

export const PAGES: DocsPage[] = docsPages(DATA)
/** the published languages, English first: only those delivered in full */
export const LANGS = SITE_LANGS.filter((lang) =>
  isDelivered(PAGES, lang, TRANSLATIONS, DICTIONARIES[lang]),
)

const contextOf = (page: DocsPage, lang: string) => ({
  lang,
  s: docsStrings(lang),
  translate: translator(page, lang, TRANSLATIONS),
})
/** a page's body in a language */
export const bodyOf = (page: DocsPage, lang: string) =>
  renderPage(page, DATA, contextOf(page, lang), PAGES)
/** a page's title and description for search engines in a language */
export const headOf = (page: DocsPage, lang: string) => ({
  headTitle: pageHeadTitle(page, contextOf(page, lang)),
  description: pageDescription(page, DATA, contextOf(page, lang)),
})

/**
 * The main site's server-rendered markers (`<!--[-->`, `<!---->`): the docs never hydrate the
 * chrome, so its copies drop them, as the Help pages' do
 */
const dropHydrationMarkers = (html: string) =>
  html.replace(/<!--(?:\[-?\d*|\]|[a-z0-9]{0,8})-->/g, '')

/** a language's top bar (the section current on the home), the footer and the logo's path */
export function chromeOf(lang: string, home: boolean) {
  const bars = DATA.chrome.bars[lang]!
  const {
    parts: [bar, footer],
    defs,
  } = shareLogo(
    dropHydrationMarkers(home ? bars.hub : bars.topbar),
    dropHydrationMarkers(bars.footer),
  )
  return { bar: bar!, footer: footer!, defs, hint: bars.hint }
}
/** the main site's share picture */
export const OG_IMAGE = { url: absolute('og-image.png'), ...DATA.og }
export const THEME_SCRIPT = DATA.chrome.theme
/** the main site's page script, one cached file (scripts/build-docs.mjs writes it) */
export const SCRIPT_SRC = docsScriptPath(DATA.chrome.script)

/** every page's path in every published language (`[...lang]` routes) */
export const langParam = (lang: string) => (lang === 'en' ? undefined : lang)
