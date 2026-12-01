// SPDX-License-Identifier: Apache-2.0
// Gathers what the Help pages read into .cache/help.json (docs/spec/help-site.md,
// Build and hosting): the app's apps and formats (file-kind.ts, new links, the shell's names),
// each app's Keyboard shortcuts list (Guide pages),
// the main site's top bar for the Help site in every language, the heading font's faces
// and, when the style site's data is there, today's head script. Run with Bun, by
// scripts/build-help.mjs.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildVersion } from '@gladoffice/web/config/build-version'
import { OG_IMAGE, sectionChrome } from '@gladoffice/web/config/site-pages'
import type { Strings } from '../src/i18n/types'
import { readAppData, shellDictionaries } from '../src/help/lib/app-data'
import { APP_LINKS, APP_SLUGS } from '../src/help/lib/apps'
import { helpStrings } from '../src/help/i18n/strings'
import { INDEX_IDS, pathOf } from '../src/help/lib/links'
import {
  SHORTCUT_APPS,
  joinLists,
  type ListGroup,
  type ShortcutApp,
} from '../src/help/lib/shortcuts'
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

const chrome = await sectionChrome({
  section: 'help',
  version: buildVersion(REPO),
  langs: [...SITE_LANGS],
  labels: (lang) => {
    const s = dictionaries[lang as keyof typeof dictionaries]!
    return {
      navAbout: s.navAbout,
      navPrivacy: s.navPrivacy,
      navLicenses: s.licences,
      navStyles: s.navStyles,
      navHelp: s.navHelp,
      navDocs: s.navDocs,
      openApp: s.openGladOffice,
      opensInNewTab: s.newTab,
    }
  },
  sectionName: (lang) => helpStrings(lang).sectionName,
  // the Help link's dropdown: the three index pages (help-site.md, Help menu)
  menu: (lang) => {
    const s = helpStrings(lang)
    const [help, apps, formats, conversions] = INDEX_IDS
    return [
      { label: s.wayApps, href: pathOf(apps, lang) },
      { label: s.wayFormats, href: pathOf(formats, lang) },
      { label: s.crumbConvert, href: pathOf(conversions, lang) },
      // the hub's list of guides (Guide pages)
      { label: s.wayGuides, href: `${pathOf(help, lang)}#guides` },
    ]
  },
})

/**
 * Each app's Keyboard shortcuts list in every language, on both systems (Guide pages):
 * scripts/help-shortcuts.ts, run once as Windows and Linux and once as a Mac.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
function shortcutLists(system: 'win' | 'mac') {
  // this script runs under Bun, so process.execPath is bun
  const run = spawnSync(
    process.execPath,
    ['--preload', join(HERE, 'help-shortcuts-preload.mjs'), join(HERE, 'help-shortcuts.ts')],
    {
      env: { ...process.env, GLADOFFICE_SHORTCUTS_SYSTEM: system },
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
      maxBuffer: 256 << 20,
    },
  )
  if (run.status !== 0)
    throw new Error(`the ${system} keyboard lists failed (scripts/help-shortcuts.ts)`)
  return JSON.parse(run.stdout) as {
    lists: Record<ShortcutApp, Record<string, ListGroup[]>>
    sheetsInApp: Record<string, ListGroup[]>
  }
}
const [win, mac] = [shortcutLists('win'), shortcutLists('mac')]
const shortcuts = Object.fromEntries(
  SHORTCUT_APPS.map((app) => [
    app,
    Object.fromEntries(
      SITE_LANGS.map((lang) => [
        lang,
        joinLists(
          win.lists[app][lang]!,
          mac.lists[app][lang]!,
          app === 'sheet' ? win.sheetsInApp[lang] : undefined,
        ),
      ]),
    ),
  ]),
)
/** the scripts' code, which the pages inline themselves (the CSP allows each by its hash) */
const code = (html: string) => html.replace(/^<script>\n?|\n?<\/script>$/g, '')

/** the heading face, Bricolage Grotesque, from the font site (`{FONTS}` is its address) */
function fontFaces(family: string, slug: string): string {
  const list = JSON.parse(
    readFileSync(join(REPO, 'packages', 'fonts', 'hosted', slug, 'faces.json'), 'utf8'),
  ) as {
    ranges: string[]
    faces: { weight: [number, number]; file: string; italic?: boolean; r?: number }[]
  }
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
 * style site's data of the same build; without it (a Help build alone) the pages keep the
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
  join(CACHE, 'help.json'),
  JSON.stringify({
    app: readAppData(APP_LINKS, await shellDictionaries(SITE_LANGS)),
    chrome: { ...chrome, theme: code(chrome.theme), script: code(chrome.script) },
    fonts: fontFaces('Bricolage Grotesque', 'bricolagegrotesque'),
    // the main site's share picture until the site draws its own (Search engines)
    og: { width: OG_IMAGE.width, height: OG_IMAGE.height, alt: OG_IMAGE.alt },
    shortcuts,
    ...(today ? { today } : {}),
  }),
)
console.log(
  `help data:${APP_SLUGS.length} apps, the top bar in ${Object.keys(chrome.bars).length} languages` +
    (today ? ", today's style" : "; no style site data, so no today's style"),
)
