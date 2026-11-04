#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Splits the style site between two Pages projects (docs/spec/styles-site.md,
 * Deploying with the main site): after `bun run build:web` and `bun run build:styles-site`,
 * writes `dist/`, `dist-styles2/` and the Worker's generated configuration. Shared assets,
 * English pages and all root sitemaps stay with the app in `dist/`.
 * Run `node tools/check-web-build.mjs` after it.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sitemapIndexXml } from '../apps/web/config/sitemap-index.ts'
import { hostLimitErrors, projectForPath, siteFiles } from './check-web-build.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_FILES = 19_000

/**
 * The second Pages project's languages (owner decision, 2026-11-04): the Worker counts requests, so
 * the less-visited languages go there; English and the twelve others stay with the app in `dist/`.
 */
export const SECOND_GROUP = ['it', 'nl', 'pl', 'cs', 'ms', 'he', 'th', 'vi', 'id']

/** Put the second group's languages in `dist-styles2/`, each language whole; refuse a project over 19,000 files. */
export function splitStyleFiles(main, styles) {
  const first = new Map(main.filter(({ path }) => !path.startsWith('styles/') && !/^sitemap-styles-.+\.xml$/.test(path)).map((file) => [file.path, file]))
  if (!first.has('sitemap.xml')) first.set('sitemap.xml', { path: 'sitemap.xml', size: 0 })
  const second = [{ path: '_headers', size: 0 }]
  const languagesB = new Set()
  for (const file of styles) {
    if (file.path === '_headers') continue
    const lang = /^styles\/([^/]+)\//.exec(file.path)?.[1]
    if (SECOND_GROUP.includes(lang)) {
      languagesB.add(lang)
      second.push(file)
    } else first.set(file.path, file)
  }
  const result = { first: [...first.values()], second, languagesB: [...languagesB].sort() }
  for (const [name, files] of [['dist', result.first], ['dist-styles2', result.second]]) {
    if (files.length > MAX_FILES)
      throw new Error(`${name} would hold ${files.length.toLocaleString('en')} files, over the 19,000 limit (1,000 below the host limit): move a language to the other project (SECOND_GROUP in tools/add-styles-site.mjs) or reduce the site before deploying.`)
    const errors = hostLimitErrors(name, files)
    if (errors.length) throw new Error(errors.join('\n'))
  }
  return result
}

/** the first line of the style site's rules in a `_headers` file (apps/styles-site/scripts/build.mjs) */
const MARK = '# The style site ('

/** the main site's header rules with the style site's (`styles`) at the end, replacing any earlier copy */
export function mergeHeaders(app, styles) {
  const at = app.indexOf(MARK)
  const own = (at < 0 ? app : app.slice(0, at)).replace(/\n*$/, '\n')
  return `${own}${styles.endsWith('\n') ? styles : `${styles}\n`}`
}

export function addStyleSite({
  dist,
  styles,
  siteUrl,
  second = resolve(dist, '..', 'dist-styles2'),
  routerConfig = join(ROOT, 'workers/styles-router/wrangler.toml'),
}) {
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
  const source = siteFiles(styles)
  const split = splitStyleFiles(siteFiles(dist), source)
  const headers = mergeHeaders(readFileSync(join(dist, '_headers'), 'utf8'), readFileSync(join(styles, '_headers'), 'utf8'))
  const config = readFileSync(routerConfig, 'utf8')
  const generatedConfig = resolve(dist, '..', 'workers/styles-router/wrangler.generated.toml')
  rmSync(join(dist, 'styles'), { recursive: true, force: true })
  rmSync(second, { recursive: true, force: true })
  mkdirSync(second, { recursive: true })
  for (const name of readdirSync(dist))
    if (/^sitemap-styles-.+\.xml$/.test(name)) rmSync(join(dist, name))
  for (const { path } of source) {
    if (path === '_headers') continue
    const target = join(projectForPath(`/${path}`, split.languagesB) === 'B' ? second : dist, path)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(styles, path), target)
  }
  writeFileSync(join(dist, '_headers'), headers)
  writeFileSync(join(second, '_headers'), headers)
  writeFileSync(join(dist, 'sitemap.xml'), sitemapIndexXml(siteUrl, readdirSync(dist)))
  mkdirSync(dirname(generatedConfig), { recursive: true })
  const routes = split.languagesB.flatMap((lang) => [lang, `${lang}/*`])
    .map((path) => `{ pattern = "gladoffice.com/styles/${path}", zone_name = "gladoffice.com" }`)
  writeFileSync(generatedConfig, `${config.replace(/^\[vars\]/m,
    `# Generated by tools/add-styles-site.mjs; never edit these routes.\nroutes = [${routes.join(', ')}]\n\n[vars]`,
  ).trimEnd()}\n`)
  return split
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'
  addStyleSite({
    dist: join(ROOT, 'dist'),
    styles: join(ROOT, 'dist-styles'),
    siteUrl: site.endsWith('/') ? site : `${site}/`,
  })
  console.log('The style site is split between dist/ and dist-styles2/; the Worker config is workers/styles-router/wrangler.generated.toml. Now run node tools/check-web-build.mjs.')
}
