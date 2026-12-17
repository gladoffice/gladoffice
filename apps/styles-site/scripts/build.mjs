#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the style site, gladoffice.com/styles (docs/spec/styles-site.md, Build and hosting):
 *   1. renders what is missing or stale (scripts/render.mjs; `--no-render` skips it),
 *   2. gathers the site data and the main site's top bar (scripts/data.ts, under Bun),
 *   3. draws the share pictures not drawn yet (scripts/share.mjs; `--no-render` skips it),
 *      then `astro build` into dist-styles/styles/ and the sitemaps into dist-styles/,
 *   4. adds the live previews in each of their languages (with the preview bar's scheme
 *      listener; into dist-styles-preview/ when GLADOFFICE_STYLES_PREVIEWS_URL is set), the
 *      fallback heroes and the template thumbnails (into dist-styles-thumb/ when
 *      GLADOFFICE_STYLES_THUMBS_URL is set), the share pictures beside the previews, and the
 *      _headers files, and the build record (the commit and whether the tree was clean when
 *      the build started; tools/build-source.mjs).
 * dist-styles/ is laid out like the main site's dist/ and deploys as a static-assets Worker of
 * its own on gladoffice.com/styles and /<lang>/styles (wrangler.styles.toml). `--local-assets` (local review and tests only, never a deploy): the
 * pictures and fonts come from the repository through links in dist-styles/styles/_img and
 * _font, on the site's own origin.
 */
import { withFontSites } from '@gladoffice/fonts/sites'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { buildSource, writeSourceRecord } from '../../../tools/build-source.mjs'
import { CACHE, REPO, SITE_ROOT, readCatalog } from '../src/lib/paths.mjs'
import { shareCacheFile, shareOutFile } from '../src/lib/share.mjs'
import { renderShares, shareCards } from './share.mjs'
import { siteHeaderRule } from './site-headers.mjs'
import {
  PREVIEW_SITE_DIR,
  migratePreviewCache,
  previewCacheFile,
  previewCsp,
  previewLangs,
  previewOutFile,
  previewSiteHeaders,
  withPreviewBar,
} from '../src/lib/preview.mjs'

const source = buildSource(REPO)
const args = process.argv.slice(2)
if (args.includes('--local-assets')) {
  process.env.GLADOFFICE_IMAGES_URL = '/styles/_img/'
  process.env.GLADOFFICE_FONTS_URL = '/styles/_font/'
}
/**
 * laid out like the main site's dist/: the English pages and the shared files in styles/,
 * another language's pages in <lang>/styles/, the sitemaps and _headers at the root
 */
const ROOT = join(REPO, 'dist-styles')
const OUT = join(ROOT, 'styles')
/** a language's folder (`de`, `zh-TW`), as Astro writes it under styles/ */
const LANG_FOLDER = /^[a-z]{2}(?:-[A-Z]{2})?$/
const THUMB_OUT = join(REPO, 'dist-styles-thumb')
const PREVIEW_OUT = join(REPO, PREVIEW_SITE_DIR)
const env = (name, fallback) => process.env[name]?.trim() || fallback
const slash = (url) => (url.endsWith('/') ? url : `${url}/`)
const PICTURE_SITES = env(
  'GLADOFFICE_IMAGES_URL',
  'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))
/** the font sites, in order: a family's slug gives its site (`fontSite`) */
const FONT_SITES = env(
  'GLADOFFICE_FONTS_URL',
  'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))
const THUMBS_SITE = process.env.GLADOFFICE_STYLES_THUMBS_URL?.trim()
const PREVIEWS_SITE = process.env.GLADOFFICE_STYLES_PREVIEWS_URL?.trim() || undefined
/** the main site, which the style site is part of */
const SITE_URL = slash(env('GLADOFFICE_SITE_URL', 'https://gladoffice.com/'))
/** placeholders the render script leaves in the previews (scripts/render.mjs) */
const PICTURE_TOKEN = 'https://gladoffice-picture.invalid/'
const FONT_TOKEN = 'https://gladoffice-font.invalid/'

const run = (command, argv, options = {}) => {
  const result = spawnSync(command, argv, { stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const childEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }

if (!args.includes('--no-render')) run(process.execPath, [join(SITE_ROOT, 'scripts', 'render.mjs')])
{
  // a cache from before per-language previews (render.mjs does the same on a render)
  const manifestPath = join(CACHE, 'renders.json')
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  const metaById = new Map(readCatalog().map((t) => [t.id, t]))
  const own = (id) => (metaById.has(id) ? previewLangs(metaById.get(id))[0] : undefined)
  if (migratePreviewCache(CACHE, manifest, own))
    writeFileSync(manifestPath, JSON.stringify(manifest))
}
run('bun', [join(SITE_ROOT, 'scripts', 'data.ts')], { cwd: SITE_ROOT })
// the share pictures every page names (Search engines): drawn before the pages, which name
// only those that exist
const shares = await shareCards(JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8')))
if (!args.includes('--no-render')) await renderShares(shares)
rmSync(ROOT, { recursive: true, force: true })
run('npx', ['astro', 'build', '--silent'], { cwd: SITE_ROOT, env: childEnv })
// the language goes first (URLs; owner, 2026-12-01): Astro writes a language's pages under the
// site's base, styles/de/, and they are served at de/styles/; the shared files stay in styles/
for (const name of readdirSync(OUT))
  if (LANG_FOLDER.test(name) && statSync(join(OUT, name)).isDirectory()) {
    mkdirSync(join(ROOT, name), { recursive: true })
    renameSync(join(OUT, name), join(ROOT, name, 'styles'))
  }
run('bun', [join(SITE_ROOT, 'scripts', 'sitemaps.ts')], { cwd: SITE_ROOT })

const data = JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8'))
const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
const styles = only?.length ? data.styles.filter((s) => only.includes(s.id)) : data.styles

const pictureUrl = (name) => {
  const match = /^img([1-9]\d*)-/.exec(name)
  return `${PICTURE_SITES[match ? Number(match[1]) : 0] ?? PICTURE_SITES[0]}${name}`
}

// live previews: one file per website and language, pictures and fonts from their sites
let previews = 0
let previewBytes = 0
const missing = []
rmSync(PREVIEW_OUT, { recursive: true, force: true })
mkdirSync(join(OUT, 'hero'), { recursive: true })
const siteHeroes = new Map(
  styles.filter((s) => s.hero?.kind === 'site').map((s) => [s.hero.id, s.hero.langs ?? []]),
)
for (const [id, langs] of siteHeroes)
  for (const lang of langs) {
    const source = previewCacheFile(CACHE, id, lang)
    if (!existsSync(source)) {
      missing.push(`preview ${id} ${lang}`)
      continue
    }
    const html = withFontSites(withPreviewBar(readFileSync(source, 'utf8')), FONT_TOKEN, FONT_SITES)
      .replace(/https:\/\/gladoffice-picture\.invalid\/([^"'\s)&]+)/g, (_, name) =>
        pictureUrl(name),
      )
      // the frame is sandboxed (an opaque origin): pictures load with CORS, as the app's do
      .replace(/<img (?![^>]*crossorigin)/g, '<img crossorigin="anonymous" ')
    if (html.includes(PICTURE_TOKEN)) throw new Error(`preview ${id} still names the placeholder`)
    const out = previewOutFile(REPO, PREVIEWS_SITE, lang, id)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, html)
    previews++
    previewBytes += Buffer.byteLength(html)
  }
// fallback heroes
let heroBytes = 0
for (const id of new Set(styles.filter((s) => s.hero?.kind === 'render').map((s) => s.hero.id))) {
  const source = join(CACHE, 'heroes', `${id}.webp`)
  if (!existsSync(source)) {
    missing.push(`hero ${id}`)
    continue
  }
  copyFileSync(source, join(OUT, 'hero', `${id}.webp`))
  heroBytes += statSync(source).size
}
// share pictures, beside the previews (on the preview site when it is set)
let shareCount = 0
let shareBytes = 0
for (const name of shares.keys()) {
  const source = shareCacheFile(CACHE, name)
  if (!existsSync(source)) {
    missing.push(`share ${name}`)
    continue
  }
  const out = shareOutFile(REPO, PREVIEWS_SITE, name)
  mkdirSync(dirname(out), { recursive: true })
  copyFileSync(source, out)
  shareCount++
  shareBytes += statSync(source).size
}
// thumbnails of every template a page lists, and of every occasion's (Today's style)
const thumbDir = THUMBS_SITE ? THUMB_OUT : join(OUT, 'thumb')
rmSync(THUMB_OUT, { recursive: true, force: true })
mkdirSync(thumbDir, { recursive: true })
let thumbs = 0
let thumbBytes = 0
for (const id of new Set([
  ...styles.flatMap((s) => s.templates),
  ...data.today.occasions.map((o) => o.template),
])) {
  const source = join(CACHE, 'thumbs', `${id}.webp`)
  if (!existsSync(source)) {
    missing.push(`thumb ${id}`)
    continue
  }
  copyFileSync(source, join(thumbDir, `${id}.webp`))
  thumbs++
  thumbBytes += statSync(source).size
}
if (THUMBS_SITE)
  writeFileSync(
    join(THUMB_OUT, '_headers'),
    [
      '/*',
      '  Access-Control-Allow-Origin: *',
      '  Cross-Origin-Resource-Policy: cross-origin',
      '  X-Content-Type-Options: nosniff',
      '  Cache-Control: no-cache',
      '',
    ].join('\n'),
  )

if (args.includes('--local-assets')) {
  symlinkSync(join(REPO, 'packages', 'templates', 'assets', 'img'), join(OUT, '_img'))
  symlinkSync(join(REPO, 'packages', 'fonts', 'hosted'), join(OUT, '_font'))
}

// _headers: the CSP allows our sites and the inline scripts by hash
const htmlFiles = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (lstatSync(path).isSymbolicLink()) continue
    if (statSync(path).isDirectory()) walk(path)
    else htmlFiles.push(path)
  }
}
walk(ROOT)
const hashes = new Set()
for (const file of htmlFiles) {
  if (!file.endsWith('.html') || relative(ROOT, file).startsWith('styles/preview/')) continue
  const html = readFileSync(file, 'utf8')
  // inline scripts but data (JSON-LD), which the browser never runs
  for (const match of html.matchAll(
    /<script(?![^>]*\b(?:src=|type="application\/(?:ld\+)?json"))[^>]*>([\s\S]*?)<\/script>/g,
  ))
    if (match[1]) hashes.add(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`)
}
const origins = (urls) => [
  ...new Set(urls.map((u) => new URL(u, 'https://styles.invalid/').origin)),
]
const pictureOrigins = origins(PICTURE_SITES).filter((o) => o !== 'https://styles.invalid')
const fontOrigin = origins(FONT_SITES).filter((o) => o !== 'https://styles.invalid')
const thumbOrigin = THUMBS_SITE ? origins([THUMBS_SITE]) : []
const previewOrigin = PREVIEWS_SITE ? origins([PREVIEWS_SITE]) : []
const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].sort().join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${[...pictureOrigins, ...thumbOrigin].join(' ')}`,
  `font-src 'self' ${fontOrigin.join(' ')}`,
  "connect-src 'self'",
  `frame-src 'self'${previewOrigin.map((o) => ` ${o}`).join('')}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
const localPreviewCsp = previewCsp({ pictureOrigins, fontOrigins: fontOrigin, ancestors: [] })
if (PREVIEWS_SITE)
  writeFileSync(
    join(PREVIEW_OUT, '_headers'),
    previewSiteHeaders(
      previewCsp({
        pictureOrigins,
        fontOrigins: fontOrigin,
        ancestors: origins([SITE_URL]),
      }),
    ),
  )
// The style site's header rules (docs/spec/styles-site.md, Header rules): its own Worker serves
// them alone, so the site-wide rule carries the app's headers but its policy, its Trusted Types
// report and its require-corp (the preview site's frames send no CORP headers), then the style
// site's own policy.
writeFileSync(
  join(ROOT, '_headers'),
  [
    '# The style site (docs/spec/styles-site.md, Header rules): apps/styles-site/scripts/build.mjs',
    ...siteHeaderRule(csp),
    '/styles/_astro/*',
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    // today's scripts and the calendar's dates, named by their content (Today's style)
    '/styles/t/*',
    '  ! Cache-Control',
    '  Cache-Control: public, max-age=31536000, immutable',
    ...(PREVIEWS_SITE
      ? []
      : [
          '/styles/preview/*',
          '  ! Content-Security-Policy',
          `  Content-Security-Policy: ${localPreviewCsp}`,
        ]),
    // the local picture and font folders answer CORS as the picture and font sites do
    ...(args.includes('--local-assets')
      ? [
          '/styles/_img/*',
          '  Access-Control-Allow-Origin: *',
          '/styles/_font/*',
          '  Access-Control-Allow-Origin: *',
        ]
      : []),
    '',
  ].join('\n'),
)
writeSourceRecord(ROOT, source)

// the thumbnail and preview sites within Cloudflare Pages' 20,000 files of a project; the
// pages are the style site's own Worker, which check-web-build counts (99,000 files)
const count = (dir) => {
  if (!existsSync(dir)) return 0
  let n = 0
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (lstatSync(path).isSymbolicLink()) continue
    n += lstatSync(path).isDirectory() ? count(path) : 1
  }
  return n
}
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`
const sites = [
  [ROOT, 'set GLADOFFICE_STYLES_THUMBS_URL and GLADOFFICE_STYLES_PREVIEWS_URL'],
  [THUMB_OUT, 'start thumb1'],
  [PREVIEW_OUT, 'start preview1'],
]
const counts = sites.map(([dir]) => count(dir))
console.log(
  `${relative(REPO, ROOT)}: ${counts[0]} files (its own Worker, check-web-build); ${previews} previews (${mb(previewBytes)}) in ` +
    `${PREVIEWS_SITE ? relative(REPO, PREVIEW_OUT) : `${relative(REPO, OUT)}/preview`}, ` +
    `heroes ${mb(heroBytes)}; ${shareCount} share pictures (${mb(shareBytes)}); ${thumbs} thumbnails (${mb(thumbBytes)}) in ${relative(REPO, thumbDir)}` +
    (THUMBS_SITE ? `; ${relative(REPO, THUMB_OUT)}: ${counts[1]} files` : '') +
    (PREVIEWS_SITE ? `; ${relative(REPO, PREVIEW_OUT)}: ${counts[2]} files` : ''),
)
if (missing.length)
  console.warn(`${missing.length} renders missing, e.g. ${missing.slice(0, 3).join(', ')}`)
sites.forEach(([dir, fix], i) => {
  if (counts[i] > (i ? 20000 : 99000))
    console.warn(
      `${relative(REPO, dir)} has ${counts[i]} files, over the host's ${i ? '20,000' : '99,000'}: ${fix}`,
    )
})
