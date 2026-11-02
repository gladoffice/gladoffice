#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Renders for the style site (docs/spec/styles-site.md, Thumbnails and Live preview), kept in
 * apps/styles-site/.cache and redone only for templates whose file changed:
 *   thumbs/<id>.webp     every template's first screen, small
 *   heroes/<id>.webp     a larger first screen of each style's fallback hero
 *   previews/<id>/<lang>/index.html   the web export of each style's website hero in each of
 *                        its languages (scripts/preview-jobs.mjs), without pictures and font
 *                        files (they load from the picture and font sites)
 * Uses the artboard render harness (packages/artboard/dev/render.html): GLADOFFICE_RENDER_URL
 * when set, else its own dev server on port 4264.
 *   node scripts/render.mjs [--only id,id] [--limit n] [--skip-thumbs] [--skip-previews]
 */
/* global window, createImageBitmap, OffscreenCanvas -- code run inside the render page */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CACHE, REPO, TEMPLATES, readCatalog, readStyles } from '../src/lib/paths.mjs'
import { migratePreviewCache, previewCacheFile, previewLangs } from '../src/lib/preview.mjs'
import { pickHeroes } from '../src/lib/select.mjs'
import { previewVariants, renderHash } from './preview-jobs.mjs'

const { inlineAssetsForRender, withBrowser } = await import(
  join(TEMPLATES, 'tools', 'lib', 'browser.mjs')
)

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const only = value('--only')?.split(',')
const limit = Number(value('--limit') ?? Infinity)

/** the first screen fits this box (CSS px of the grid at 2× is about this) */
export const THUMB_BOX = { width: 360, height: 450 }
const HERO_BOX = { width: 960, height: 1200 }
const QUALITY = 0.72

const catalog = readCatalog()
const heroes = pickHeroes(
  readStyles().map((s) => s.id),
  catalog,
)
const heroRenders = new Set(
  [...heroes.values()].filter((h) => h.kind === 'render').map((h) => h.id),
)
const sites = new Set([...heroes.values()].filter((h) => h.kind === 'site').map((h) => h.id))

const manifestPath = join(CACHE, 'renders.json')
/** @type {Record<string, string>} job key → hash of the template file it was made from */
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
const save = () => writeFileSync(manifestPath, JSON.stringify(manifest, null, 0))
for (const dir of ['thumbs', 'heroes', 'previews']) mkdirSync(join(CACHE, dir), { recursive: true })
const metaById = new Map(catalog.map((t) => [t.id, t]))
// previews made before per-language previews move to their template's own language
if (
  migratePreviewCache(CACHE, manifest, (id) =>
    metaById.has(id) ? previewLangs(metaById.get(id))[0] : undefined,
  )
)
  save()

const sourceOf = (id) => readFileSync(join(TEMPLATES, 'templates', `${id}.json`))

/** jobs whose output is missing or older than the template */
const jobs = []
for (const t of catalog) {
  if (only && !only.includes(t.id)) continue
  const kinds = []
  if (!flag('--skip-thumbs')) kinds.push('thumb')
  if (!flag('--skip-thumbs') && heroRenders.has(t.id)) kinds.push('hero')
  if (!flag('--skip-previews') && sites.has(t.id)) kinds.push('preview')
  for (const kind of kinds)
    if (kind !== 'preview') jobs.push({ id: t.id, kind, key: `${kind}:${t.id}` })
    else
      for (const v of await previewVariants(t))
        jobs.push({ id: t.id, kind, key: `preview:${t.id}:${v.lang}`, variant: v })
}
const todo = []
for (const job of jobs) {
  const out =
    job.kind === 'preview'
      ? previewCacheFile(CACHE, job.id, job.variant.lang)
      : join(CACHE, job.kind === 'thumb' ? 'thumbs' : 'heroes', `${job.id}.webp`)
  const hash = job.variant?.hash ?? renderHash(sourceOf(job.id))
  if (existsSync(out) && manifest[job.key] === hash) continue
  todo.push({ ...job, hash })
}
// the pages' tops first: previews, then fallback heroes, then thumbnails
const ORDER = { preview: 0, hero: 1, thumb: 2 }
todo.sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
todo.splice(limit)
console.log(`${todo.length} of ${jobs.length} renders to do`)
if (!todo.length) process.exit(0)

/** the export's pictures load from the picture site the page names at build time */
const PICTURE_TOKEN = 'https://gladoffice-picture.invalid/'
const FONT_TOKEN = 'https://gladoffice-font.invalid/'

let server = null
let base = process.env.GLADOFFICE_RENDER_URL
if (!base) {
  const { createServer } = await import('vite')
  server = await createServer({
    configFile: join(REPO, 'packages', 'artboard', 'dev', 'vite.config.ts'),
    server: { port: 4264, strictPort: true, host: '127.0.0.1' },
    logLevel: 'error',
  })
  await server.listen()
  base = 'http://127.0.0.1:4264/'
}

const started = Date.now()
let done = 0
try {
  await withBrowser(async (first) => {
    // a context of our own: closing the page newPage() made would close its context
    const context = await first.context().browser().newContext({ deviceScaleFactor: 1 })
    let page = first
    /** a fresh render page: after a crash, and every few hundred renders (the canvas leaks) */
    const open = async () => {
      if (page !== first) await page.close().catch(() => undefined)
      page = await context.newPage()
      await page.goto(new URL('render.html', base).href, { timeout: 300_000 })
      await page.waitForFunction(() => typeof window.__renderPage === 'function', null, {
        timeout: 120_000,
      })
    }
    await open()
    for (const job of todo) {
      try {
        if (job.kind === 'preview') await preview(page, job.id, job.variant)
        else await shot(page, job.id, job.kind === 'thumb' ? THUMB_BOX : HERO_BOX, job.kind)
        manifest[job.key] = job.hash
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`${job.key}: ${message.split('\n')[0]}`)
        if (/crash|closed|Target/i.test(message)) await open()
      }
      if (++done % 50 === 0) {
        save()
        const each = (Date.now() - started) / done
        console.log(`${done}/${todo.length}, ${Math.round(each)} ms each`)
      }
      if (done % 300 === 0) await open()
    }
  })
} finally {
  save()
  await server?.close()
}

/** The first screen as WebP, fitted into `box`. */
async function shot(page, id, box, kind) {
  const t = inlineAssetsForRender(JSON.parse(sourceOf(id).toString('utf8')))
  const width = Math.ceil(t.width)
  const height = Math.ceil(t.height)
  await page.setViewportSize({ width, height })
  await page.evaluate(([tpl]) => window.__renderPage(tpl, 0), [t])
  const jpeg = await page.screenshot({
    type: 'jpeg',
    quality: 92,
    clip: { x: 0, y: 0, width, height },
  })
  const scale = Math.min(box.width / width, box.height / height, 1)
  const webp = await page.evaluate(
    async ([b64, w, h, q]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'high',
      })
      const canvas = new OffscreenCanvas(w, h)
      canvas.getContext('2d').drawImage(bitmap, 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: q })
      const buf = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < buf.length; i += 0x8000)
        s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      return btoa(s)
    },
    [jpeg.toString('base64'), Math.round(width * scale), Math.round(height * scale), QUALITY],
  )
  writeFileSync(
    join(CACHE, kind === 'thumb' ? 'thumbs' : 'heroes', `${id}.webp`),
    Buffer.from(webp, 'base64'),
  )
}

/**
 * The web export of a website template in one of its languages, as the app makes it (both
 * colour schemes), with its pictures and fonts pointing at placeholder origins the build
 * replaces by the picture and font sites. Only the first page and the files it needs are kept.
 */
async function preview(page, id, variant) {
  // backgrounds and fills as the editor holds them: data URLs (the export writes them as files)
  const t = inlineAssetsForRender(variant.doc(), { fields: ['background', 'fill'] })
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'group') visit(el.children)
      if ((el.type === 'image' || el.type === 'media') && el.src?.startsWith('asset:'))
        el.src = PICTURE_TOKEN + el.src.slice(6)
      if (el.type === 'media' && el.poster?.startsWith('asset:'))
        el.poster = PICTURE_TOKEN + el.poster.slice(6)
    }
  }
  for (const p of t.pages) visit(p.elements)
  const files = await page.evaluate(
    async ([tpl, repo, uiLang]) => {
      const bundle = await import(`/@fs${repo}/packages/artboard/src/export/html/bundle.ts`)
      const dark = await import(`/@fs${repo}/packages/stylepick/src/engine/dark.ts`)
      const doc = { ...tpl, kind: 'site' }
      const scheme = doc.colorScheme ?? dark.schemeOf(doc)
      const map = await bundle.exportHtmlFiles(doc, 'site', { scheme, uiLang })
      const out = {}
      for (const [path, data] of map)
        if (typeof data === 'string') out[path] = data
        else if (path.startsWith('assets/')) {
          // the page's own files (vectors, pictures embedded in the template) as data URLs
          let bin = ''
          for (const byte of data) bin += String.fromCharCode(byte)
          const ext = path.slice(path.lastIndexOf('.') + 1)
          const type = ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext
          out[path] = `data:image/${type};base64,${btoa(bin)}`
        }
      return out
    },
    [t, REPO, variant.uiLang],
  )
  const names = Object.keys(files)
  const first = names.find((n) => n === 'index.html') ?? names.find((n) => n.endsWith('.html'))
  if (!first) throw new Error('the export has no page')
  // one file: the page with its own style sheets inlined (the font sheet pointing at the font site)
  let html = files[first]
  html = html.replace(/<link rel="stylesheet" href="([^":]+)">/g, (link, path) => {
    const css = files[path]
    if (css === undefined) return link
    const body =
      path === 'fonts/fonts.css'
        ? css.replace(/url\("(?!https?:)([^"]+)"\)/g, `url("${FONT_TOKEN}$1")`)
        : css
    return `<style>${body.replace(/<\/style/gi, '<\\/style')}</style>`
  })
  // the page's own files (assets/…) become data URLs: only index.html is kept
  html = html.replace(/(src|href)="(assets\/[^"]+)"/g, (attr, name, path) => {
    const file = files[path]
    if (file === undefined) return attr
    if (file.startsWith('data:')) return `${name}="${file}"`
    return path.endsWith('.svg')
      ? `${name}="data:image/svg+xml;base64,${Buffer.from(file).toString('base64')}"`
      : attr
  })
  const file = previewCacheFile(CACHE, id, variant.lang)
  rmSync(dirname(file), { recursive: true, force: true })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
}
