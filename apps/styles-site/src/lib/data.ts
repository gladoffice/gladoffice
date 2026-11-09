// SPDX-License-Identifier: Apache-2.0
/**
 * What the pages read (docs/spec/styles-site.md): the site data `scripts/data.ts` gathered, and
 * the addresses of this build (build-time variables, production defaults).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  cardColours,
  cardPicture,
  orderStyles,
  pictureAt,
  rowOf,
  subcategories,
  familiesWithStyles,
  type Row,
  type Subcategory,
} from './browse'
import { defaultPreviewLang, previewCacheFile, previewSrc } from './preview.mjs'
import {
  SHARE_HEIGHT,
  SHARE_WIDTH,
  shareCacheFile,
  shareName,
  shareUrl,
  type ShareCard,
} from './share.mjs'
import { calendarData, movableDays, themeSheet, todayHead } from './today.mjs'
import { calendarPath, pagePath, site } from './urls'
import { SITE_LANGS, type Hero, type SiteData, type SiteLang, type Style } from './types'

export { SITE_LANGS, type SiteLang, type Style }
export { templateName } from './template-groups'
export type { Design } from './types'

const data = JSON.parse(
  readFileSync(join(process.cwd(), '.cache', 'site-data.json'), 'utf8'),
) as SiteData

/** each language's name in its own script */
const LANG_NAMES: Record<SiteLang, string> = {
  en: 'English',
  fr: 'Français',
  zh: '简体中文',
  'zh-TW': '繁體中文',
  de: 'Deutsch',
  es: 'Español',
  ja: '日本語',
  ko: '한국어',
  pt: 'Português',
  it: 'Italiano',
  ru: 'Русский',
  ar: 'العربية',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  nl: 'Nederlands',
  pl: 'Polski',
  cs: 'Čeština',
  ms: 'Bahasa Melayu',
  he: 'עברית',
}

/** a language's name in its own language and script: the site's own, else the platform's */
export function langName(code: string): string {
  const own = LANG_NAMES[code as SiteLang]
  if (own) return own
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code
    return name.charAt(0).toLocaleUpperCase(code) + name.slice(1)
  } catch {
    return code
  }
}

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback
const slash = (url: string) => (url.endsWith('/') ? url : `${url}/`)

/** the main site's origin, which the style site shares (canonical, sitemap and JSON-LD addresses) */
const SITE_URL = slash(env('GLADOFFICE_SITE_URL', 'https://gladoffice.com/'))
/** a path of this origin as a production address */
export const absolute = (path: string) => new URL(path, SITE_URL).href
const PICTURE_SITES = env(
  'GLADOFFICE_IMAGES_URL',
  'https://img0.gladoffice.com/,https://img1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))
const FONTS_URL = slash(env('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/'))
/** the font site as a prompt names it: absolute (Style page, Prompt) */
export const PROMPT_FONTS_URL = absolute(FONTS_URL)
/** the preview site (Build and hosting), or none: the site's own `preview/` */
const PREVIEWS_SITE = process.env.GLADOFFICE_STYLES_PREVIEWS_URL?.trim() || undefined
/** the thumbnail site, or the site's own folder */
const THUMBS_URL = slash(env('GLADOFFICE_STYLES_THUMBS_URL', site('thumb/')))

/** the main site's top bar, About dialog and scripts per language (scripts/chrome.ts) */
export const CHROME = JSON.parse(
  readFileSync(join(process.cwd(), '.cache', 'chrome.json'), 'utf8'),
) as {
  theme: string
  script: string
  /** a style page's bar and Home's (its "/ Styles" current, no search), and the footer */
  bars: Record<
    string,
    { topbar: string; home: string; about: string; hint: string; footer: string }
  >
  /** the markup in a style page's bar where the search box goes */
  searchSlot: string
  /** the markup in a style page's bar where the page's own buttons go (the contents) */
  toolsSlot: string
}

export const STYLES = data.styles
const FAMILIES = data.families
export const TEMPLATES_BY_ID = new Map(Object.entries(data.templates))

/** the styles that get pages: all, or `GLADOFFICE_STYLES_ONLY` (ids, for quick local builds) */
export const PAGE_STYLES = (() => {
  const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
  return only?.length ? STYLES.filter((s) => only.includes(s.id)) : STYLES
})()

/** the picture sites, in order (the browser builds its card pictures from them) */
export const PICTURE_SITE_LIST: readonly string[] = PICTURE_SITES

/** A picture of the picture library, from the site its name says (architecture.md). */
export const pictureUrl = (name: string, thumb = false) => pictureAt(PICTURE_SITES, name, thumb)

export { pagePath }

/** the browser's option names and the picker's strings in a language (Browsing the styles) */
export const browseDefs = (lang: SiteLang) => data.browse[lang]
/** the style tags by id (Pages, Style page) */
export const STYLE_TAGS = data.tags
export const pickerLabels = (lang: SiteLang) => data.pickerLabels[lang]

/** Home's order (`orderStyles`), the same in every language */
let order: Style[] | undefined
export const homeOrder = (): Style[] =>
  (order ??= orderStyles(
    STYLES,
    browseDefs('en').families.flatMap((f) => f.children.map((c) => `${f.id}/${c.id}`)),
  ))

export { cardColours, cardPicture }

/** the sub-categories that have styles, in the taxonomy's order, named in `lang` */
export const subcategoriesIn = (lang: SiteLang): Subcategory[] =>
  subcategories(
    browseDefs(lang),
    STYLES.map((s) => s.category),
  )

/** the families that have styles, in the taxonomy's order, with their counts */
export const familiesIn = () =>
  familiesWithStyles(
    browseDefs('en'),
    STYLES.map((s) => s.category),
  )

/** the rows of `browse-<lang>.json`, in Home's order */
export const browseRows = (lang: SiteLang): Row[] => homeOrder().map((st) => rowOf(st, lang))

/** where the font site goes in the built prompts (build-data.ts, buildPrompts) */
const FONTS_TOKEN = '{FONTS}'
let prompts: Record<SiteLang, Record<string, string>> | undefined
/** a style's prompt in a language (Style page, Prompt) */
export function promptOf(lang: SiteLang, id: string): string {
  prompts ??= JSON.parse(readFileSync(join(process.cwd(), '.cache', 'prompts.json'), 'utf8'))
  return (prompts![lang][id] ?? '').replaceAll(FONTS_TOKEN, PROMPT_FONTS_URL)
}

let buckets: Record<string, Record<string, unknown>> | undefined
/** the prompt data buckets, `<lang>/<NN>` → `{ [styleId]: StylePromptData }` (Style page, Prompt) */
export function promptBuckets(): Record<string, Record<string, unknown>> {
  buckets ??= JSON.parse(readFileSync(join(process.cwd(), '.cache', 'prompt-buckets.json'), 'utf8'))
  return buckets!
}

export const STYLE_BY_ID = new Map(STYLES.map((s) => [s.id, s]))

export const familyName = (id: string, lang: SiteLang) =>
  FAMILIES.find((f) => f.id === id)?.name[lang] ?? id
export const categoryLabel = (id: string, lang: SiteLang) => data.categoryLabels[lang][id] ?? id

export const fontSlug = (family: string) => data.fonts[family]?.slug
export const fontStack = (family: string) =>
  data.fonts[family]?.stack ?? `${JSON.stringify(family)}, system-ui, sans-serif`
export const FONT_FAMILIES = Object.keys(data.fonts)
export const fontFaceCss = (family: string) =>
  (data.fonts[family]?.css ?? '').replaceAll('{FONTS}', FONTS_URL)

/** The app's links for a template, in the page's language (shell.md, Deep links): same origin. */
export const useLink = (id: string, lang: SiteLang) =>
  `/new?template=${encodeURIComponent(id)}&lang=${lang}`
export const previewLink = (id: string, lang: SiteLang) =>
  `/?lang=${lang}#/templates/${encodeURIComponent(id)}`
/** the occasion menu's links, `__ID__` for the template or style (Today's style, The occasion menu) */
export const occasionLinks = (lang: SiteLang, onCalendar = false) => ({
  preview: previewLink('__ID__', lang),
  use: useLink('__ID__', lang),
  style: pagePath(lang, '__ID__'),
  calendarPage: calendarPath(lang),
  ...(onCalendar ? {} : { calendar: calendarPath(lang) }),
})
export const thumbUrl = (id: string) => `${THUMBS_URL}${id}.webp`

/** the languages the render script made a site hero's preview in, its own first */
export const previewLangsReady = (hero: Hero) =>
  (hero.langs ?? []).filter((lang) =>
    existsSync(previewCacheFile(join(process.cwd(), '.cache'), hero.id, lang)),
  )
/** the address of a preview in one language (Live preview) */
export const previewUrl = (id: string, lang: string) => previewSrc(PREVIEWS_SITE, lang, id)
export { defaultPreviewLang }

/** A page's sharing picture (Search engines): its address, words and size. */
export interface PageImage {
  url: string
  alt: string
  type: string
  width?: number
  height?: number
}

/**
 * The share picture of a card (Search engines), once the build has drawn it; else the
 * still life `fallback` from the picture site, as a page had before share pictures.
 */
export function shareImage(card: ShareCard, alt: string, fallback?: string): PageImage | undefined {
  const name = shareName(card)
  if (existsSync(shareCacheFile(join(process.cwd(), '.cache'), name)))
    return {
      url: shareUrl(PREVIEWS_SITE, absolute, name),
      alt,
      type: 'image/jpeg',
      width: SHARE_WIDTH,
      height: SHARE_HEIGHT,
    }
  return fallback ? { url: absolute(pictureUrl(fallback)), alt, type: 'image/webp' } : undefined
}

/** whether the render script made this hero's preview or picture (a page never links a missing one) */
export const heroReady = (hero: Hero) =>
  hero.kind === 'site'
    ? previewLangsReady(hero).length > 0
    : existsSync(join(process.cwd(), '.cache', 'heroes', `${hero.id}.webp`))

const renderedThumbs = new Set(
  existsSync(join(process.cwd(), '.cache', 'thumbs'))
    ? readdirSync(join(process.cwd(), '.cache', 'thumbs')).map((f) => f.replace(/\.webp$/, ''))
    : [],
)
/** whether a template has its thumbnail (a card without one shows its name on the style's surface) */
export const thumbReady = (id: string) => renderedThumbs.has(id)

// --- today's style (Today's style, Delivery) -----------------------------------------------

/** Home's movable days: the build's year and the next */
const TODAY_YEARS: [number, number] = [new Date().getFullYear(), new Date().getFullYear() + 1]
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 10)

let todayCache: { head: string; files: Map<string, string> } | undefined
/**
 * The inline head script (the same on every page) and the files under /styles/t/: each
 * occasion's theme stylesheet, in a folder named by their content, and each language's
 * calendar data.
 */
/** a style that has a page here */
const styleOf = (id: string | undefined) => PAGE_STYLES.find((st) => st.id === id)

function todayBuild() {
  if (todayCache) return todayCache
  const { themes, occasions, movable } = data.today
  const files = new Map<string, string>()
  const sheets = new Map<string, string>()
  for (const o of occasions) {
    const t = themes[o.theme]!
    const fonts = [...new Set([t.display.family, t.body.family].map(fontSlug).filter(Boolean))]
    sheets.set(
      o.id,
      themeSheet({
        id: o.id,
        theme: t,
        display: fontStack(t.display.family),
        body: fontStack(t.body.family),
        fonts: fonts.map((slug) => site(`f/${slug}.css`)),
        template: o.template,
        names: o.names,
        ...(styleOf(o.style) && { style: o.style!, styleNames: styleOf(o.style)!.names }),
      }),
    )
  }
  const folder = hashOf([...sheets].map(([id, css]) => `${id}\n${css}`).join('\n'))
  for (const [id, css] of sheets) files.set(`${folder}/${id}.css`, css)
  // a fixed date's sheet under its MMDD too, so the head needs no table of fixed days
  for (const o of occasions)
    if (o.date) files.set(`${folder}/${o.date.replace('-', '')}.css`, sheets.get(o.id)!)
  const head = todayHead({
    b: site(`t/${folder}/`),
    m: movableDays(
      movable,
      occasions.filter((o) => !o.date).map((o) => o.id),
      TODAY_YEARS,
    ),
  })
  const dates = calendarData(movable)
  for (const lang of SITE_LANGS) {
    const body = `${JSON.stringify({
      ...dates,
      o: occasions.map((o) => [o.id, o.names[lang], o.date ? o.date.replace('-', '') : '']),
      tb: thumbUrl('__ID__'),
      c: data.today.tables,
    })}\n`
    files.set(`calendar-${lang}-${hashOf(body)}.json`, body)
  }
  return (todayCache = { head, files })
}
/** the files under /styles/t/ */
export const todayFiles = () => todayBuild().files
/** the inline script in the head of every page but a style page */
export const todayHeadScript = () => todayBuild().head
/** a language's calendar data (The calendar) */
export const calendarDataUrl = (lang: SiteLang) =>
  site(`t/${[...todayFiles().keys()].find((name) => name.startsWith(`calendar-${lang}-`))!}`)
