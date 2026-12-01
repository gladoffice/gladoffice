#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The last step of `bun run build:site` (docs/spec/architecture.md, Build and hosting): after
 * `build:web`, `build:styles-site`, `build:help-site` and `build:docs-site`, rewrites the
 * sitemap index `dist/sitemap.xml` to list the app's sitemap and the per-language sitemaps at
 * the root of `dist-styles/`, `dist-help/` and `dist-docs/`. Each folder deploys as a Worker of
 * its own on the one domain, so every sitemap is served at `https://gladoffice.com/<name>`.
 * Nothing is copied.
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sitemapIndexXml } from '../apps/web/config/sitemap-index.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Writes `<dist>/sitemap.xml` from the sitemaps at the roots of `dist` and of `sites`. */
export function writeSitemapIndex({ dist, sites, siteUrl }) {
  if (!existsSync(join(dist, 'sitemap-app.xml')))
    throw new Error(`${dist} has no sitemap-app.xml: run bun run build:web first`)
  const names = [dist, ...sites].filter((dir) => existsSync(dir)).flatMap((dir) => readdirSync(dir))
  const xml = sitemapIndexXml(siteUrl, names)
  writeFileSync(join(dist, 'sitemap.xml'), xml)
  return xml
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'
  const xml = writeSitemapIndex({
    dist: join(ROOT, 'dist'),
    sites: [join(ROOT, 'dist-styles'), join(ROOT, 'dist-help'), join(ROOT, 'dist-docs')],
    siteUrl: site.endsWith('/') ? site : `${site}/`,
  })
  console.log(`dist/sitemap.xml lists ${xml.match(/<sitemap>/g)?.length ?? 0} sitemaps.`)
}
