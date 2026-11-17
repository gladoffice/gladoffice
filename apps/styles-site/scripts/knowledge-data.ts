// SPDX-License-Identifier: Apache-2.0
// Gathers what the Knowledge pages read into .cache/knowledge.json (docs/spec/knowledge-site.md,
// Build and hosting): the app's apps and formats (file-kind.ts, new links, the shell's names),
// the main site's top bar for the Knowledge site in every language, the heading font's faces
// and, when the style site's data is there, today's head script. Run with Bun, by
// scripts/build-knowledge.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildVersion } from '@gladoffice/web/config/build-version'
import { OG_IMAGE, knowledgeChrome } from '@gladoffice/web/config/site-pages'
import type { Strings } from '../src/i18n/types'
import { readAppData, shellDictionaries } from '../src/knowledge/lib/app-data'
import { APP_LINKS, APP_SLUGS } from '../src/knowledge/lib/apps'
import { knowledgeStrings } from '../src/knowledge/i18n/strings'
import { INDEX_IDS, pathOf } from '../src/knowledge/lib/links'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { buildToday } from '../src/lib/today-build'
import { SITE_LANGS, type SiteData } from '../src/lib/types'
import { site } from '../src/lib/urls'

const dictionaries = Object.fromEntries(
  await Promise.all(
    SITE_LANGS.map(
      async (lang) =>
        [lang, ((await import(`../src/i18n/${lang}.ts`)) as { default: Strings }).default] as const,
    ),
  ),
)

const chrome = await knowledgeChrome({
  version: buildVersion(REPO),
  langs: [...SITE_LANGS],
  labels: (lang) => {
    const s = dictionaries[lang as keyof typeof dictionaries]!
    return {
      navAbout: s.navAbout,
      navPrivacy: s.navPrivacy,
      navLicenses: s.licences,
      navStyles: s.navStyles,
      navKnowledge: s.navKnowledge,
      openApp: s.openGladOffice,
      opensInNewTab: s.newTab,
    }
  },
  sectionName: (lang) => knowledgeStrings(lang).sectionName,
  // the Knowledge link's dropdown: the three index pages (knowledge-site.md, Knowledge menu)
  menu: (lang) => {
    const s = knowledgeStrings(lang)
    const [, apps, formats, conversions] = INDEX_IDS
    return [
      { label: s.wayApps, href: pathOf(apps, lang) },
      { label: s.wayFormats, href: pathOf(formats, lang) },
      { label: s.crumbConvert, href: pathOf(conversions, lang) },
    ]
  },
})
/** the scripts' code, which the pages inline themselves (the CSP allows each by its hash) */
const code = (html: string) => html.replace(/^<script>\n?|\n?<\/script>$/g, '')

/** the heading face, Bricolage Grotesque, from the font site (`{FONTS}` is its address) */
function fontFaces(family: string, slug: string): string {
  const list = JSON.parse(
    readFileSync(join(REPO, 'packages', 'fonts', 'hosted', slug, 'faces.json'), 'utf8'),
  ) as { ranges: string[]; faces: { weight: [number, number]; file: string; italic?: boolean; r?: number }[] }
  return list.faces
    .filter((f) => !f.italic)
    .map((f) => {
      const [lo, hi] = f.weight
      const range = f.r === undefined ? '' : `unicode-range:${list.ranges[f.r]};`
      return `@font-face{font-family:${JSON.stringify(family)};font-style:normal;font-weight:${lo === hi ? lo : `${lo} ${hi}`};font-stretch:75% 100%;font-display:swap;src:url("{FONTS}${slug}/${f.file}") format("woff2");${range}}`
    })
    .join('\n')
}

/**
 * Today's head script, the same as the style site's pages carry (lib/today-build.ts), from the
 * style site's data of the same build; without it (a Knowledge build alone) the pages keep the
 * default look.
 */
function todayHead(): string | undefined {
  const file = join(CACHE, 'site-data.json')
  if (!existsSync(file)) return undefined
  const data = JSON.parse(readFileSync(file, 'utf8')) as SiteData
  const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
  const year = new Date().getFullYear()
  return buildToday(data, {
    pageStyles: only?.length ? data.styles.filter((s) => only.includes(s.id)) : data.styles,
    thumbUrl: site('thumb/__ID__.webp'),
    years: [year, year + 1],
  }).head
}

const today = todayHead()
mkdirSync(CACHE, { recursive: true })
writeFileSync(
  join(CACHE, 'knowledge.json'),
  JSON.stringify({
    app: readAppData(APP_LINKS, await shellDictionaries(SITE_LANGS)),
    chrome: { ...chrome, theme: code(chrome.theme), script: code(chrome.script) },
    fonts: fontFaces('Bricolage Grotesque', 'bricolagegrotesque'),
    // the main site's share picture until the site draws its own (Search engines)
    og: { width: OG_IMAGE.width, height: OG_IMAGE.height, alt: OG_IMAGE.alt },
    ...(today ? { today } : {}),
  }),
)
console.log(
  `knowledge data: ${APP_SLUGS.length} apps, the top bar in ${Object.keys(chrome.bars).length} languages` +
    (today ? ", today's style" : "; no style site data, so no today's style"),
)
