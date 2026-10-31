#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Builds styles.gladoffice.com (docs/spec/styles-site.md, Build and hosting):
 *   1. renders what is missing or stale (scripts/render.mjs; `--no-render` skips it),
 *   2. gathers the site data (scripts/data.ts, under Bun),
 *   3. `astro build` into dist-styles/,
 *   4. adds the live previews (with the preview bar's scheme listener), the fallback heroes and the template thumbnails (into
 *      dist-styles-thumb/ when GLADOFFICE_STYLES_THUMBS_URL is set), and the _headers file.
 * `--local-assets` (local review and tests only, never a deploy): the pictures and fonts come
 * from the repository through links in dist-styles/_img and _font, on the site's own origin.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { CACHE, REPO, SITE_ROOT } from '../src/lib/paths.mjs'
import { withPreviewBar } from '../src/lib/preview.mjs'

const args = process.argv.slice(2)
if (args.includes('--local-assets')) {
  process.env.GLADOFFICE_IMAGES_URL = '/_img/'
  process.env.GLADOFFICE_FONTS_URL = '/_font/'
}
const OUT = join(REPO, 'dist-styles')
const THUMB_OUT = join(REPO, 'dist-styles-thumb')
const env = (name, fallback) => process.env[name]?.trim() || fallback
const slash = (url) => (url.endsWith('/') ? url : `${url}/`)
const PICTURE_SITES = env(
  'GLADOFFICE_IMAGES_URL',
  'https://img0.gladoffice.com/,https://img1.gladoffice.com/',
)
  .split(',')
  .map((s) => slash(s.trim()))
const FONTS_URL = slash(env('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/'))
const THUMBS_SITE = process.env.GLADOFFICE_STYLES_THUMBS_URL?.trim()
/** placeholders the render script leaves in the previews (scripts/render.mjs) */
const PICTURE_TOKEN = 'https://gladoffice-picture.invalid/'
const FONT_TOKEN = 'https://gladoffice-font.invalid/'

const run = (command, argv, options = {}) => {
  const result = spawnSync(command, argv, { stdio: 'inherit', ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
const childEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }

if (!args.includes('--no-render')) run(process.execPath, [join(SITE_ROOT, 'scripts', 'render.mjs')])
run('bun', [join(SITE_ROOT, 'scripts', 'data.ts')], { cwd: SITE_ROOT })
rmSync(OUT, { recursive: true, force: true })
run('npx', ['astro', 'build', '--silent'], { cwd: SITE_ROOT, env: childEnv })

const data = JSON.parse(readFileSync(join(CACHE, 'site-data.json'), 'utf8'))
const only = process.env.GLADOFFICE_STYLES_ONLY?.split(',').map((s) => s.trim())
const styles = only?.length ? data.styles.filter((s) => only.includes(s.id)) : data.styles

const pictureUrl = (name) => {
  const match = /^img([1-9]\d*)-/.exec(name)
  return `${PICTURE_SITES[match ? Number(match[1]) : 0] ?? PICTURE_SITES[0]}${name}`
}

// live previews: one file per website, pictures and fonts from their sites
let previews = 0
let previewBytes = 0
const missing = []
mkdirSync(join(OUT, 'preview'), { recursive: true })
mkdirSync(join(OUT, 'hero'), { recursive: true })
for (const id of new Set(styles.filter((s) => s.hero?.kind === 'site').map((s) => s.hero.id))) {
  const source = join(CACHE, 'previews', id, 'index.html')
  if (!existsSync(source)) {
    missing.push(`preview ${id}`)
    continue
  }
  const html = withPreviewBar(readFileSync(source, 'utf8'))
    .replace(/https:\/\/gladoffice-picture\.invalid\/([^"'\s)&]+)/g, (_, name) => pictureUrl(name))
    .replaceAll(FONT_TOKEN, FONTS_URL)
    // the frame is sandboxed (an opaque origin): pictures load with CORS, as the app's do
    .replace(/<img (?![^>]*crossorigin)/g, '<img crossorigin="anonymous" ')
  if (html.includes(PICTURE_TOKEN)) throw new Error(`preview ${id} still names the placeholder`)
  writeFileSync(join(OUT, 'preview', `${id}.html`), html)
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
// thumbnails of every template a page lists
const thumbDir = THUMBS_SITE ? THUMB_OUT : join(OUT, 'thumb')
rmSync(THUMB_OUT, { recursive: true, force: true })
mkdirSync(thumbDir, { recursive: true })
let thumbs = 0
let thumbBytes = 0
for (const id of new Set(styles.flatMap((s) => s.templates))) {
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
      '  Cross-Origin-Resource-Policy: same-site',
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
walk(OUT)
const hashes = new Set()
for (const file of htmlFiles) {
  if (!file.endsWith('.html') || relative(OUT, file).startsWith('preview/')) continue
  const html = readFileSync(file, 'utf8')
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g))
    if (match[1]) hashes.add(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`)
}
const origins = (urls) => [
  ...new Set(urls.map((u) => new URL(u, 'https://styles.invalid/').origin)),
]
const pictureOrigins = origins(PICTURE_SITES).filter((o) => o !== 'https://styles.invalid')
const fontOrigin = origins([FONTS_URL]).filter((o) => o !== 'https://styles.invalid')
const thumbOrigin = THUMBS_SITE ? origins([THUMBS_SITE]) : []
const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].sort().join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${[...pictureOrigins, ...thumbOrigin].join(' ')}`,
  `font-src 'self' ${fontOrigin.join(' ')}`,
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
const previewCsp = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  `img-src 'self' data: blob: ${pictureOrigins.join(' ')}`,
  `media-src 'self' data: blob: ${pictureOrigins.join(' ')}`,
  `font-src 'self' data: ${fontOrigin.join(' ')}`,
  "frame-ancestors 'self'",
].join('; ')
writeFileSync(
  join(OUT, '_headers'),
  [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '/_astro/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/preview/*',
    '  ! Content-Security-Policy',
    `  Content-Security-Policy: ${previewCsp}`,
    // the local picture and font folders answer CORS as the picture and font sites do
    ...(args.includes('--local-assets')
      ? [
          '/_img/*',
          '  Access-Control-Allow-Origin: *',
          '/_font/*',
          '  Access-Control-Allow-Origin: *',
        ]
      : []),
    '',
  ].join('\n'),
)

const files = htmlFiles.length + 1 + (THUMBS_SITE ? 0 : 0)
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`
console.log(
  `dist-styles: ${files} files; ${previews} previews (${mb(previewBytes)}), heroes ${mb(heroBytes)}; ` +
    `${thumbs} thumbnails (${mb(thumbBytes)}) in ${relative(REPO, thumbDir)}`,
)
if (missing.length)
  console.warn(`${missing.length} renders missing, e.g. ${missing.slice(0, 3).join(', ')}`)
if (files > 20000)
  console.warn(
    `dist-styles has ${files} files, over Cloudflare Pages' 20,000: set GLADOFFICE_STYLES_THUMBS_URL`,
  )
