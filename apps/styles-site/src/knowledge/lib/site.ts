// SPDX-License-Identifier: Apache-2.0
/**
 * What the Knowledge pages read (docs/spec/knowledge-site.md): the content, the app's data and
 * the main site's chrome that scripts/knowledge-data.ts gathered into .cache/knowledge.json,
 * and the addresses of this build (build-time variables, production defaults).
 */
import { withFontSites } from '@gladoffice/fonts/sites'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppData } from './app-data'
import { makeApps, type AppSlug } from './apps'
import { pageIn, type KnowledgeLang, type PageEntry } from './content'
import { CONTENT } from './content-files'
import { makeLinks, pathOf } from './links'
import { makeModel } from './model'
import { chromeScriptPath } from './chrome-files.mjs'
import { firstSentence, renderText } from './text'

const cache = JSON.parse(readFileSync(join(process.cwd(), '.cache', 'knowledge.json'), 'utf8')) as {
  app: AppData
  chrome: {
    theme: string
    script: string
    bars: Record<
      string,
      { topbar: string; hub: string; about: string; hint: string; footer: string }
    >
  }
  fonts: string
  og: { width: number; height: number; alt: string }
  today?: string
}

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback
const slash = (url: string) => (url.endsWith('/') ? url : `${url}/`)
/** the main site's origin, which the Knowledge site shares */
export const SITE_URL = slash(env('GLADOFFICE_SITE_URL', 'https://gladoffice.com/'))
/** a path of this origin as a production address */
export const absolute = (path: string) => new URL(path, SITE_URL).href
/** the font sites, in order: a family's slug gives its site (`fontSite`) */
const FONT_SITES = env(
  'GLADOFFICE_FONTS_URL',
  'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))

export { CONTENT }
export const APPS = makeApps(cache.app)
export const MODEL = makeModel(CONTENT, APPS)
const LINKS = makeLinks((id) => CONTENT.byId.has(id))
/**
 * The main site's server-rendered markers (`<!--[-->`, `<!--]-->`, `<!---->`, `<!--1moxikz-->`):
 * the Knowledge pages never hydrate the chrome, so its copies drop them (Build and hosting,
 * Page weight)
 */
const dropHydrationMarkers = (html: string) =>
  html.replace(/<!--(?:\[-?\d*|\]|[a-z0-9]{0,8})-->/g, '')
export const CHROME = {
  ...cache.chrome,
  bars: Object.fromEntries(
    Object.entries(cache.chrome.bars).map(([lang, bar]) => [
      lang,
      Object.fromEntries(
        Object.entries(bar).map(([k, v]) => [k, dropHydrationMarkers(v)]),
      ) as typeof bar,
    ]),
  ),
}
/** the main site's page script as a cached file (lib/chrome-files.mjs) */
export const CHROME_SCRIPT_SRC = chromeScriptPath(cache.chrome.script)
/** today's head script (the style site's), when this build has the style site's data */
export const TODAY_HEAD = cache.today
/** The visitor's choice to fold the GladOffice intro. */
export const INTRO_KEY = 'gladoffice.knowledge.intro'
/** the heading face's @font-face rules, from the font site */
export const FONT_FACES = withFontSites(cache.fonts, '{FONTS}', FONT_SITES)

/** the main site's share picture (site-pages.ts OG_IMAGE) until the site draws its own */
export const OG_IMAGE = { url: absolute('og-image.png'), ...cache.og }

/** a text field as HTML in a language, its page links resolved (`from`: the page, for the list) */
export const html = (text: string, lang: KnowledgeLang, from: string) =>
  renderText(text, { page: (id) => LINKS.href(id, lang, from) })

/** a page id's address in a language, or undefined for a missing page (allowed by the switch) */
export const hrefOf = (id: string, lang: KnowledgeLang, from: string) => LINKS.href(id, lang, from)

/** a page's card line in a language: its description cut to the first sentence */
export const lineOf = (page: PageEntry, lang: KnowledgeLang) =>
  firstSentence(pageIn(page, lang).data.description)

/** the address of an app's page, or undefined when it has none yet */
export const appHref = (slug: AppSlug, lang: KnowledgeLang, from: string) =>
  hrefOf(`apps/${slug}`, lang, from)

/** every page's path in every language (`[...lang]` routes) */
export const langParam = (lang: KnowledgeLang) => (lang === 'en' ? undefined : lang)
export { pathOf }
