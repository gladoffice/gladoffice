#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Merges the style site into the main site's build for one deploy (docs/spec/styles-site.md,
 * Deploying with the main site): after `bun run build:web` and `bun run build:styles-site`,
 * copies `dist-styles/` (`styles/`, `sitemap-styles-<lang>.xml`) into `dist/`, appends its
 * `/styles/*` header rules to `dist/_headers` and rewrites the sitemap index `dist/sitemap.xml`.
 * Run `node tools/check-web-build.mjs` after it.
 */
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sitemapIndexXml } from '../apps/web/config/sitemap-index.ts'

/** the first line of the style site's rules in a `_headers` file (apps/styles-site/scripts/build.mjs) */
const MARK = '# The style site ('

/** the main site's header rules with the style site's (`styles`) at the end, replacing any earlier copy */
export function mergeHeaders(app, styles) {
  const at = app.indexOf(MARK)
  const own = (at < 0 ? app : app.slice(0, at)).replace(/\n*$/, '\n')
  return `${own}${styles.endsWith('\n') ? styles : `${styles}\n`}`
}

export function addStyleSite({ dist, styles, siteUrl }) {
  for (const need of [join(dist, 'index.html'), join(dist, '_headers')])
    if (!existsSync(need)) throw new Error(`${need} is missing: run bun run build:web first`)
  if (!existsSync(join(styles, 'styles')) || !existsSync(join(styles, '_headers')))
    throw new Error(`${styles} has no style site: run bun run build:styles-site first`)
  if (['_img', '_font'].some((name) => existsSync(join(styles, 'styles', name))))
    throw new Error('dist-styles was built with --local-assets, for local review only: rebuild it')
  // thumbnails and previews belong on their own sites (docs/spec/styles-site.md, File count)
  for (const [folder, variable] of [
    ['thumb', 'GLADOFFICE_STYLES_THUMBS_URL'],
    ['preview', 'GLADOFFICE_STYLES_PREVIEWS_URL'],
  ])
    if (existsSync(join(styles, 'styles', folder)))
      throw new Error(
        `dist-styles holds styles/${folder}/, which would put its files in the main project: rebuild it with ${variable} set`,
      )
  rmSync(join(dist, 'styles'), { recursive: true, force: true })
  for (const name of readdirSync(dist))
    if (/^sitemap-styles-.+\.xml$/.test(name)) rmSync(join(dist, name))
  for (const name of readdirSync(styles))
    if (name !== '_headers') cpSync(join(styles, name), join(dist, name), { recursive: true })
  writeFileSync(
    join(dist, '_headers'),
    mergeHeaders(
      readFileSync(join(dist, '_headers'), 'utf8'),
      readFileSync(join(styles, '_headers'), 'utf8'),
    ),
  )
  writeFileSync(join(dist, 'sitemap.xml'), sitemapIndexXml(siteUrl, readdirSync(dist)))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'
  addStyleSite({
    dist: join(root, 'dist'),
    styles: join(root, 'dist-styles'),
    siteUrl: site.endsWith('/') ? site : `${site}/`,
  })
  console.log('The style site is in dist/styles/; now run node tools/check-web-build.mjs.')
}
