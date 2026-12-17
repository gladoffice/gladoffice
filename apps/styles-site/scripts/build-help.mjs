#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the Help site (docs/spec/help-site.md, Build and hosting):
 *   1. the icon data (scripts/make-icon-data.mjs: every glyph a page names),
 *   2. what the pages read (scripts/help-data.ts, under Bun: the app's apps and formats,
 *      the main site's top bar, the heading font, today's style when the style site's data
 *      is there),
 *   3. `astro build --config astro.help.config.mjs` into dist-help/ (the pages at the paths
 *      they are served at: `help.html`, `help/apps/pdf.html`, `de/help/apps/pdf.html`; the
 *      sitemaps at the root),
 *   4. the one icon file (scripts/help-icons.ts, under Bun: every icon the pages refer to,
 *      the pages pointed at it),
 *   5. `_redirects` (the format spellings) and `_headers` (the security headers and the content
 *      security policy with the inline scripts by hash), the build record (the commit and
 *      whether the tree was clean when the build started; tools/build-source.mjs), and prints
 *      the file count.
 * dist-help/ deploys as a static-assets Worker of its own on gladoffice.com/help and
 * /<lang>/help (wrangler.help.toml).
 * It renders nothing with a browser and never needs the style site's renders.
 * GLADOFFICE_HELP_ALLOW_MISSING=1 shows a link to a page that does not exist yet as plain
 * text and lists those links, instead of failing (until all content is merged).
 * `--local-assets` (local review and tests only, never a deploy): the fonts come from the
 * repository through a link in dist-help/help/_assets/_font, on the site's own origin.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { buildSource, writeSourceRecord } from '../../../tools/build-source.mjs'
import {
  ASSETS_PATH,
  MAP_CORE,
  MAP_SCRIPT,
  cachedScriptPath,
  chromeScriptPath,
  mapScript,
} from '../src/help/lib/chrome-files.mjs'
import { REPO, SITE_ROOT } from '../src/lib/paths.mjs'
import { pageWeights } from './help-weight.mjs'
import { siteHeaderRule } from './site-headers.mjs'

const source = buildSource(REPO)
const args = process.argv.slice(2)
if (args.includes('--local-assets')) process.env.GLADOFFICE_FONTS_URL = `${ASSETS_PATH}_font/`
const OUT = join(REPO, 'dist-help')
/** the build's file budget (Build and hosting, File count) */
export const FILE_BUDGET = 9000
const env = (name, fallback) => process.env[name]?.trim() || fallback
const slash = (url) => (url.endsWith('/') ? url : `${url}/`)
const FONT_SITES = env(
  'GLADOFFICE_FONTS_URL',
  'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))

const run = (command, argv, options = {}) => {
  const result = spawnSync(command, argv, { stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const childEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }

run(process.execPath, [join(SITE_ROOT, 'scripts', 'make-icon-data.mjs')])
run('bun', [join(SITE_ROOT, 'scripts', 'help-data.ts')], { cwd: SITE_ROOT })
rmSync(OUT, { recursive: true, force: true })
const MISSING = join(SITE_ROOT, '.cache', 'help-missing.txt')
rmSync(MISSING, { force: true })
run('npx', ['astro', 'build', '--silent', '--config', 'astro.help.config.mjs'], {
  cwd: SITE_ROOT,
  env: childEnv,
})

// every icon the pages refer to, drawn once in the site's icon file (help-icons.ts)
run('bun', [join(SITE_ROOT, 'scripts', 'help-icons.ts')], { cwd: SITE_ROOT })

// the links to pages that do not exist yet (GLADOFFICE_HELP_ALLOW_MISSING=1)
if (existsSync(MISSING)) {
  const byId = new Map()
  for (const line of readFileSync(MISSING, 'utf8').split('\n').filter(Boolean)) {
    const [id, from] = line.split('\t')
    if (!byId.has(id)) byId.set(id, new Set())
    byId.get(id).add(from)
  }
  console.warn(`${byId.size} linked pages do not exist yet (shown as plain text):`)
  for (const [id, from] of [...byId].sort())
    console.warn(`  ${id}  (from ${[...from].sort().join(', ')})`)
}

// the main site's page script, which every page loads as this one cached file (chrome-files.mjs)
{
  const { script } = JSON.parse(readFileSync(join(SITE_ROOT, '.cache', 'help.json'), 'utf8')).chrome
  writeFileSync(join(OUT, chromeScriptPath(script).slice(1)), script)
  // the conversion maps' script, one cached file for every page with a map
  const map = mapScript(
    readFileSync(createRequire(import.meta.url).resolve(MAP_CORE), 'utf8'),
    readFileSync(join(SITE_ROOT, MAP_SCRIPT), 'utf8'),
  )
  writeFileSync(join(OUT, cachedScriptPath('cmap', map).slice(1)), map)
}

// _redirects: Astro does not write a page whose name starts with `_`
const redirects = join(OUT, 'redirects.txt')
if (existsSync(redirects)) renameSync(redirects, join(OUT, '_redirects'))

if (args.includes('--local-assets'))
  symlinkSync(join(REPO, 'packages', 'fonts', 'hosted'), join(OUT, ASSETS_PATH.slice(1), '_font'))

// every file but the linked fonts
const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (lstatSync(path).isSymbolicLink()) continue
    if (statSync(path).isDirectory()) walk(path)
    else files.push(path)
  }
}
walk(OUT)

// _headers: the CSP allows our sites and the inline scripts by hash (as scripts/build.mjs)
const hashes = new Set()
for (const file of files) {
  if (!file.endsWith('.html')) continue
  const html = readFileSync(file, 'utf8')
  // inline scripts but data (JSON-LD), which the browser never runs
  for (const match of html.matchAll(
    /<script(?![^>]*\b(?:src=|type="application\/(?:ld\+)?json"))[^>]*>([\s\S]*?)<\/script>/g,
  ))
    if (match[1]) hashes.add(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`)
}
const fontOrigin = [
  ...new Set(FONT_SITES.map((site) => new URL(site, 'https://help.invalid/').origin)),
].filter((o) => o !== 'https://help.invalid')
const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].sort().join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `font-src 'self' ${fontOrigin.join(' ')}`.trim(),
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
// its own Worker serves the Help pages alone: one site-wide rule (site-headers.mjs)
writeFileSync(
  join(OUT, '_headers'),
  [
    '# The Help site (docs/spec/help-site.md, Build and hosting): apps/styles-site/scripts/build-help.mjs',
    ...siteHeaderRule(csp),
    `${ASSETS_PATH}*`,
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    ...(args.includes('--local-assets')
      ? [`${ASSETS_PATH}_font/*`, '  Access-Control-Allow-Origin: *']
      : []),
    '',
  ].join('\n'),
)
writeSourceRecord(OUT, source)

// with _headers and the build record
const count = files.length + 2
const html = files.filter((f) => f.endsWith('.html')).length
console.log(`${relative(REPO, OUT)}: ${count} files (${html} pages)`)
if (count > FILE_BUDGET) {
  console.error(`over the Help site's file budget of ${FILE_BUDGET}`)
  process.exit(1)
}
// the page weight (Build and hosting › Page weight)
const weight = pageWeights(OUT)
const kb = (n) => `${Math.round(n / 1000)} KB`
console.log(
  `size ${Math.round(weight.site / 1e6)} MB; English pages, median / largest: apps ${kb(weight.apps.median)} / ${kb(weight.apps.max)}, formats ${kb(weight.formats.median)} / ${kb(weight.formats.max)}, conversions ${kb(weight.convert.median)} / ${kb(weight.convert.max)}`,
)
console.log(`largest pages: ${weight.largest.map((p) => `${p.file} ${kb(p.size)}`).join(', ')}`)
if (weight.over.length) {
  console.error(`over the page weight budget:\n  ${weight.over.join('\n  ')}`)
  process.exit(1)
}
