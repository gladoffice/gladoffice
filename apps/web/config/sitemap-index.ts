// SPDX-License-Identifier: Apache-2.0
/**
 * The sitemap index, `sitemap.xml` (docs/spec/architecture.md, Site metadata): the app's
 * sitemap, and one per style-site language once the style site is merged into the build
 * (tools/add-styles-site.mjs rewrites it from the sitemaps present). No imports: plain Node
 * runs it from the merge script.
 */

/** a sitemap the index lists: the app's, or a style-site language's */
const LISTED = /^sitemap-(?:app|styles-[A-Za-z-]+)\.xml$/

/** the index of the sitemaps among `files` (names at the site root), the app's first */
export function sitemapIndexXml(siteUrl: string, files: readonly string[]): string {
  const listed = files
    .filter((file) => LISTED.test(file))
    .sort((a, b) =>
      a === 'sitemap-app.xml' ? -1 : b === 'sitemap-app.xml' ? 1 : a < b ? -1 : a > b ? 1 : 0,
    )
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${listed.map((file) => `<sitemap><loc>${siteUrl}${file}</loc></sitemap>\n`).join('')}</sitemapindex>
`
}
