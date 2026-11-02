// SPDX-License-Identifier: Apache-2.0
// One sitemap per language beside the site, `dist-styles/sitemap-styles-<lang>.xml`
// (docs/spec/styles-site.md, Search engines); tools/add-styles-site.mjs lists them in the main
// site's sitemap index. Run with Bun, by scripts/build.mjs after the pages.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { familiesWithStyles, subcategories } from '../src/lib/browse'
import { styleSitemap } from '../src/lib/seo'
import { SITE_LANGS, type SiteData } from '../src/lib/types'
import { pageCount } from '../src/lib/urls'

const data = JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8')) as SiteData
const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
const ids = data.styles.map((s) => s.id).filter((id) => !only?.length || only.includes(id))
const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'
const subs = subcategories(
  data.browse.en,
  data.styles.map((s) => s.category),
).map((c) => [c.family, c.id] as const)
const families = familiesWithStyles(
  data.browse.en,
  data.styles.map((s) => s.category),
).map((f) => [f.id, pageCount(f.count)] as const)
for (const lang of SITE_LANGS)
  writeFileSync(
    join(REPO, 'dist-styles', `sitemap-styles-${lang}.xml`),
    styleSitemap(
      lang,
      site.endsWith('/') ? site : `${site}/`,
      ids,
      pageCount(data.styles.length),
      subs,
      families,
    ),
  )
console.log(
  `sitemaps: ${SITE_LANGS.length} languages, ${ids.length} styles, ${families.length} families and ${subs.length} sub-categories each`,
)
