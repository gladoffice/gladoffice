// SPDX-License-Identifier: Apache-2.0
/**
 * What the pages read (docs/spec/styles-site.md): the site data `scripts/data.ts` gathered, and
 * the addresses of this build (build-time variables, production defaults).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { SITE_LANGS, type SiteData, type SiteLang, type Style, type TemplateCard } from './types'

export { SITE_LANGS, type SiteLang, type Style, type TemplateCard }
export type { Design } from './types'

const data = JSON.parse(
  readFileSync(join(process.cwd(), '.cache', 'site-data.json'), 'utf8'),
) as SiteData

/** each language's name in its own script */
export const LANG_NAMES: Record<SiteLang, string> = {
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
}

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback
const slash = (url: string) => (url.endsWith('/') ? url : `${url}/`)

export const STYLES_URL = slash(env('GLADOFFICE_STYLES_URL', 'https://styles.gladoffice.com/'))
export const APP_URL = slash(env('GLADOFFICE_SITE_URL', 'https://gladoffice.com/'))
export const PICTURE_SITES = env(
  'GLADOFFICE_IMAGES_URL',
  'https://img0.gladoffice.com/,https://img1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))
export const FONTS_URL = slash(env('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/'))
/** the thumbnail site, or the site's own folder */
export const THUMBS_URL = slash(env('GLADOFFICE_STYLES_THUMBS_URL', '/thumb/'))

export const STYLES = data.styles
export const FAMILIES = data.families
export const STYLES_BY_ID = new Map(STYLES.map((s) => [s.id, s]))
export const TEMPLATES_BY_ID = new Map(Object.entries(data.templates))

/** the styles that get pages: all, or `GLADOFFICE_STYLES_ONLY` (ids, for quick local builds) */
export const PAGE_STYLES = (() => {
  const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
  return only?.length ? STYLES.filter((s) => only.includes(s.id)) : STYLES
})()

/** A picture of the picture library, from the site its name says (architecture.md). */
export function pictureUrl(name: string, thumb = false): string {
  const match = /^img([1-9]\d*)-/.exec(name)
  const site = PICTURE_SITES[match ? Number(match[1]) : 0] ?? PICTURE_SITES[0]!
  return `${site}${thumb ? 'thumb/' : ''}${name}`
}

/** A page's path: English at the root, others under their code. */
export function pagePath(lang: SiteLang, style?: string): string {
  const prefix = lang === 'en' ? '/' : `/${lang}/`
  return style ? `${prefix}${style}` : prefix
}

export const familyName = (id: string, lang: SiteLang) =>
  FAMILIES.find((f) => f.id === id)?.name[lang] ?? id
export const categoryLabel = (id: string, lang: SiteLang) => data.categoryLabels[lang][id] ?? id
/** a template's name in `lang`, else its own */
export const templateName = (t: TemplateCard, lang: SiteLang) => t.names[lang] ?? t.name

export const fontSlug = (family: string) => data.fonts[family]?.slug
export const fontStack = (family: string) =>
  data.fonts[family]?.stack ?? `${JSON.stringify(family)}, system-ui, sans-serif`
export const FONT_FAMILIES = Object.keys(data.fonts)
export const fontFaceCss = (family: string) =>
  (data.fonts[family]?.css ?? '').replaceAll('{FONTS}', FONTS_URL)

/** The app's links for a template, in the page's language (shell.md, Deep links). */
export const useLink = (id: string, lang: SiteLang) =>
  `${APP_URL}new?template=${encodeURIComponent(id)}&lang=${lang}`
export const previewLink = (id: string, lang: SiteLang) =>
  `${APP_URL}?lang=${lang}#/templates/${encodeURIComponent(id)}`
export const thumbUrl = (id: string) => `${THUMBS_URL}${id}.webp`

/** whether the render script made this hero's preview or picture (a page never links a missing one) */
export const heroReady = (hero: { kind: 'site' | 'render'; id: string }) =>
  existsSync(
    hero.kind === 'site'
      ? join(process.cwd(), '.cache', 'previews', hero.id, 'index.html')
      : join(process.cwd(), '.cache', 'heroes', `${hero.id}.webp`),
  )

const renderedThumbs = new Set(
  existsSync(join(process.cwd(), '.cache', 'thumbs'))
    ? readdirSync(join(process.cwd(), '.cache', 'thumbs')).map((f) => f.replace(/\.webp$/, ''))
    : [],
)
/** whether a template has its thumbnail (a card without one shows its name on the style's surface) */
export const thumbReady = (id: string) => renderedThumbs.has(id)
