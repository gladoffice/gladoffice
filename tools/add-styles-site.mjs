#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Adds the style site to the main site (docs/spec/styles-site.md, Deploying with the main
 * site): after `bun run build:web` and `bun run build:styles-site`, copies `dist-styles/`
 * into `dist/`, appends its header rules to `dist/_headers` and lists its sitemaps in
 * `dist/sitemap.xml`. Both deploy as one static-assets project.
 * Run `node tools/check-web-build.mjs` after it.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sitemapIndexXml } from '../apps/web/config/sitemap-index.ts'
import { siteFiles } from './check-web-build.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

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
  // a build without the template pictures is never deployed (docs/spec/architecture.md, Sparse worktrees)
  const report = join(dist, 'gladoffice-build.json')
  if (existsSync(report) && JSON.parse(readFileSync(report, 'utf8')).sparse === true)
    throw new Error(
      'dist/ is a sparse build (GLADOFFICE_SPARSE_BUILD=1, without the template pictures): never deploy it; build again in a full checkout without the variable',
    )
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
  const headers = mergeHeaders(readFileSync(join(dist, '_headers'), 'utf8'), readFileSync(join(styles, '_headers'), 'utf8'))
  rmSync(join(dist, 'styles'), { recursive: true, force: true })
  for (const name of readdirSync(dist))
    if (/^sitemap-styles-.+\.xml$/.test(name)) rmSync(join(dist, name))
  for (const { path } of siteFiles(styles)) {
    if (path === '_headers') continue
    mkdirSync(dirname(join(dist, path)), { recursive: true })
    cpSync(join(styles, path), join(dist, path))
  }
  writeFileSync(join(dist, '_headers'), headers)
  writeFileSync(join(dist, 'sitemap.xml'), sitemapIndexXml(siteUrl, readdirSync(dist)))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'
  addStyleSite({
    dist: join(ROOT, 'dist'),
    styles: join(ROOT, 'dist-styles'),
    siteUrl: site.endsWith('/') ? site : `${site}/`,
  })
  console.log('The style site is in dist/. Now run node tools/check-web-build.mjs.')
}
