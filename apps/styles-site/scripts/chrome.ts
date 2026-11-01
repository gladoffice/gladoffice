// SPDX-License-Identifier: Apache-2.0
// The main site's top bar, About dialog and scripts for every language of the style site
// (docs/spec/styles-site.md, Top bar), rendered by the static pages' own renderer into
// .cache/chrome.json. Run with Bun, by scripts/data.ts.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Lang } from '../../../packages/i18n/src/index'
import { buildVersion } from '../../web/config/build-version'
import { siteChrome } from '../../web/config/site-pages'
import type { Strings } from '../src/i18n/types'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'

const dictionaries = Object.fromEntries(
  await Promise.all(
    SITE_LANGS.map(
      async (lang) =>
        [lang, ((await import(`../src/i18n/${lang}.ts`)) as { default: Strings }).default] as const,
    ),
  ),
)

const chrome = await siteChrome({
  version: buildVersion(REPO),
  langs: SITE_LANGS as unknown as Lang[],
  // a language without the app's static pages (pt, it): the style site's own labels
  labels: (lang) => {
    const s = dictionaries[lang as keyof typeof dictionaries]!
    return {
      navAbout: s.navAbout,
      navPrivacy: s.navPrivacy,
      navLicenses: s.licences,
      navStyles: s.navStyles,
      openApp: s.openGladOffice,
      opensInNewTab: s.newTab,
    }
  },
  sectionName: (lang) => dictionaries[lang as keyof typeof dictionaries]!.siteName,
})
/** the scripts' code, which the pages inline themselves (the CSP allows each by its hash) */
const code = (html: string) => html.replace(/^<script>\n?|\n?<\/script>$/g, '')
mkdirSync(CACHE, { recursive: true })
writeFileSync(
  join(CACHE, 'chrome.json'),
  JSON.stringify({ ...chrome, theme: code(chrome.theme), script: code(chrome.script) }),
)
console.log(`chrome: the main site's top bar in ${Object.keys(chrome.bars).length} languages`)
