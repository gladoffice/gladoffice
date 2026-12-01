// SPDX-License-Identifier: Apache-2.0
/**
 * The sitemap index, `sitemap.xml` (docs/spec/architecture.md, Site metadata): the app's
 * sitemap, and the style site's, the Help site's and the developer docs' per language once they
 * are built beside the app (tools/sitemap-index.mjs rewrites it from the sitemaps present). No
 * imports: plain Node runs it from that script.
 */

/** a sitemap the index lists: the app's, or a style-site, Help-site or docs language's */
const LISTED = /^sitemap-(?:app|(?:styles|help|docs)-[A-Za-z-]+)\.xml$/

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
