#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Fix the pictures the cut-out candidates report flags (IMAGES.md, Cut-outs: fixing the
 * catalogue in bulk), one check per run:
 *   node tools/images/cutout-fix.mjs --candidates <candidates.json>
 *     --check circled-cutout|masked-object|near-ground --work <dir> [--exclude <list.json>[,…]]
 *     [--alpha-dir <dir>] [--ids a,b] [--limit N] [--model birefnet-general]
 *     [--write] [--render] [--scale 0.25 | --render-width 1200] [--model-only] [--list-only]
 * circled-cutout: a transparent picture loses its circle and shrinks to its object.
 * masked-object:  the picture is cut out (tools/images/cutout.py, as cutout.mjs does) and
 *                 replaces the masked one where the object showed.
 * near-ground:    a rectangular picture on a ground close to the page's is cut out within
 *                 the part it showed and replaced by the cut-out where the object showed.
 * The circle checks delete the circle and ellipse shapes around the picture; near-ground the
 * rectangles behind it. Without --write it only plans (<work>/<check>/plan.json,
 * skipped.json); --render renders the changed pages before and after and writes contact
 * sheets of 24 pages (--scale sets the render scale, --render-width a width in pixels); --list-only writes the pictures that
 * pass the checks made before the model (<work>/<check>/eligible.json) and exits; --model-only stops after the model pass (its results are kept in
 * <work>/alpha, or --alpha-dir, and reused by the next run).
 */
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PNG } from 'pngjs'
import { ASSETS_ROOT, imageSize } from '../../scripts/assets-core.mjs'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  withBrowser,
  withRenderPage,
} from '../lib/browser.mjs'
import {
  alphaBox,
  alphaCoverage,
  cutoutGenerator,
  cutoutModel,
  cutoutRecord,
  placeObject,
  SCENE_SUBJECTS,
  trimBox,
  visibleRegion,
} from './cutout-core.mjs'
import {
  LIMITS,
  alphaGrid,
  applyEdits,
  assessPlacement,
  backingsBehind,
  circleMasked,
  circledEdit,
  cutoutName,
  cutSides,
  droppedContent,
  editText,
  fadeAlpha,
  flattenPage,
  hiddenShare,
  lookEdits,
  maskedEdit,
  nearGroundProblem,
  PATTERN_SUBJECTS,
  pictureProblem,
  placementProblem,
  ringsAround,
  shapedTagNames,
  shownPixels,
  sidesToFade,
  subImage,
} from './cutout-fix-core.mjs'
import { encodeWebp, insertManifestRecords, parseArgs, today } from './lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const a = parseArgs(process.argv.slice(2))
const check = a.check
const CHECKS = ['circled-cutout', 'masked-object', 'near-ground']
if (!a.candidates || !a.work || !CHECKS.includes(check)) {
  console.error(
    'usage: cutout-fix.mjs --candidates <json> --check circled-cutout|masked-object|near-ground --work <dir> [--exclude <json>[,…]] [--alpha-dir <dir>] [--ids a,b] [--limit N] [--write] [--render]',
  )
  process.exit(2)
}
const model = cutoutModel(a.model)
const work = join(a.work, check)
mkdirSync(work, { recursive: true })
const log = (...m) => console.error(`[${new Date().toISOString().slice(11, 19)}]`, ...m)

const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
const library = JSON.parse(readFileSync(join(ASSETS_ROOT, 'library.json'), 'utf8')).pictures
const report = JSON.parse(readFileSync(a.candidates, 'utf8'))
const exclude = new Set(
  (a.exclude ? String(a.exclude).split(',') : []).flatMap((file) =>
    JSON.parse(readFileSync(file, 'utf8')).map((r) => (typeof r === 'string' ? r : r.template)),
  ),
)
const alphaDir = a['alpha-dir'] ?? join(a.work, 'alpha')
const python = process.env.GLADOFFICE_CUTOUT_PYTHON ?? 'python3'
const stem = (n) => n.replace(/\.[a-z]+$/, '')
const only = a.ids ? new Set(String(a.ids).split(',')) : null
const templatesDir = join(TEMPLATES_ROOT, 'templates')

/* ---- 1. the flagged pictures, still as scanned ---- */
const wanted = new Map() // template → [{ page, id, src }]
let excluded = 0
for (const page of report.pages) {
  if (only && !only.has(page.template)) continue
  const pics = page.pictures.filter((p) => p.checks.includes(check))
  if (!pics.length) continue
  if (exclude.has(page.template)) {
    excluded++
    continue
  }
  if (!wanted.has(page.template)) wanted.set(page.template, [])
  for (const p of pics)
    wanted.get(page.template).push({
      page: page.page,
      id: p.id,
      src: p.src,
      de: p.metrics?.groundDeltaE ?? null,
    })
}
const slugs = [...wanted.keys()].sort().slice(0, a.limit ? Number(a.limit) : undefined)
const skipped = []
const texts = new Map() // template → original text
const fixes = [] // { slug, t, page (1-based), pic, flat, src }
for (const slug of slugs) {
  const text = readFileSync(join(templatesDir, `${slug}.json`), 'utf8')
  const t = JSON.parse(text)
  texts.set(slug, text)
  const skip = (w, reason) => skipped.push({ template: slug, category: t.category, ...w, reason })
  const hasCutout = t.pages.some((p, i) =>
    flattenPage(p, i).some((f) => manifest[f.el.src?.slice(6)]?.method === 'cutout'),
  )
  for (const w of wanted.get(slug)) {
    if (hasCutout) {
      skip(w, 'the template already shows a cut-out (fixed by hand)')
      continue
    }
    const flat = flattenPage(t.pages[w.page - 1], w.page - 1)
    const pic = flat.find((f) => f.el.id === w.id && f.el.type === 'image')
    if (!pic || pic.el.src !== `asset:${w.src}`) {
      skip(w, 'changed since the scan')
      continue
    }
    const problem =
      pictureProblem(pic, check, {
        subject: library[w.src]?.subject ?? '',
        scenes: SCENE_SUBJECTS,
        patterns: PATTERN_SUBJECTS,
      }) ?? (check === 'near-ground' ? nearGroundProblem(pic, flat) : null)
    if (problem) skip(w, problem)
    else fixes.push({ slug, t, page: w.page, pic, flat, src: w.src, de: w.de })
  }
}
log(
  `${check}: ${fixes.length} pictures in ${slugs.length} templates; ${skipped.length} skipped; ${excluded} pages excluded`,
)
if (a['list-only']) {
  const eligible = fixes.map((f) => ({
    template: f.slug,
    category: f.t.category,
    page: f.page,
    id: f.pic.el.id,
    src: f.src,
    de: f.de,
    bytes: manifest[f.src]?.bytes ?? null,
    subject: library[f.src]?.subject ?? '',
  }))
  writeFileSync(join(work, 'eligible.json'), `${JSON.stringify(eligible, null, 1)}\n`)
  writeFileSync(join(work, 'skipped.json'), `${JSON.stringify(skipped, null, 1)}\n`)
  process.exit(0)
}

/* ---- 2. pixels: the object's box and alpha for each picture ---- */
const accepted = [] // { fix, set, unset, box, rings, metrics }
const newAssets = [] // { after, name, record, file }
const sizes = new Map()
if (check === 'circled-cutout') {
  const names = [...new Set(fixes.map((f) => f.src))]
  const decoded = await decodeAlpha(names.map((n) => join(ASSETS_ROOT, 'img', n)))
  names.forEach((n, i) => sizes.set(n, decoded[i]))
  for (const fix of fixes) {
    const d = sizes.get(fix.src)
    if (!d.box) {
      skipped.push(skipOf(fix, 'the picture is empty'))
      continue
    }
    const keep = trimBox(d.box, LIMITS.margin, d.width, d.height)
    const edit = circledEdit(fix.pic, keep, d.width, d.height)
    const g = d.grid
    const sx = g.width / d.width
    const sy = g.height / d.height
    const cell = {
      x: Math.floor(keep.x * sx),
      y: Math.floor(keep.y * sy),
      width: Math.max(1, Math.ceil(keep.width * sx)),
      height: Math.max(1, Math.ceil(keep.height * sy)),
    }
    cell.width = Math.min(cell.width, g.width - cell.x)
    cell.height = Math.min(cell.height, g.height - cell.y)
    const grid = alphaGrid(g.data, g.width, g.height, cell)
    judge(fix, edit, grid, { ground: false }, {})
  }
} else if (check === 'masked-object') {
  const byOriginal = new Map()
  for (const f of fixes) byOriginal.set(f.src, [...(byOriginal.get(f.src) ?? []), f])
  // a cut-out the manifest already has is reused; the rest go through the model, once
  const reuse = new Map()
  for (const n of byOriginal.keys()) {
    const cut = `${stem(n)}-cut.webp`
    if (manifest[cut]?.method === 'cutout' && manifest[cut].derivedFrom === n) reuse.set(n, cut)
  }
  runModel([...byOriginal.keys()].filter((n) => !reuse.has(n)))
  log(`model done; ${reuse.size} cut-outs reused`)
  if (a['model-only']) process.exit(0)
  const reused = await decodeAlpha([...reuse.values()].map((n) => join(ASSETS_ROOT, 'img', n)))
  const reusedBy = new Map([...reuse.keys()].map((n, i) => [n, reused[i]]))
  await withBrowser(async (page) => {
    for (const [original, uses] of byOriginal) {
      const meta = manifest[original]
      const photo = meta.kind === 'photo'
      if (reuse.has(original)) {
        const name = reuse.get(original)
        const d = reusedBy.get(original)
        const keep = manifest[name].cutoutBox
        const grid = alphaGrid(d.grid.data, d.grid.width, d.grid.height)
        for (const fix of uses) {
          const edit = maskedEdit(fix.pic, {
            name,
            keep,
            imgW: meta.width,
            imgH: meta.height,
            photo,
          })
          judge(fix, edit, grid, { ground: true }, { reused: name })
        }
        continue
      }
      const run = JSON.parse(readFileSync(join(alphaDir, `${stem(original)}.json`), 'utf8'))
      const png = PNG.sync.read(readFileSync(join(alphaDir, `${stem(original)}.png`)))
      const { width, height } = png
      let alpha = new Uint8Array(width * height)
      for (let i = 0; i < alpha.length; i++) alpha[i] = png.data[i * 4 + 3]
      const coverage = alphaCoverage(alpha)
      const box0 = alphaBox(alpha, width, height)
      if (!box0 || coverage < LIMITS.objectMin || coverage > LIMITS.objectMax) {
        for (const fix of uses)
          skipped.push(
            skipOf(
              fix,
              `no clear object (the model kept ${Math.round(coverage * 100)} % of the picture)`,
            ),
          )
        continue
      }
      // fade a side the object runs into, unless it lies on the page edge wherever it is used
      const sides = cutSides(alpha, width, height)
      const keep0 = trimBox(box0, LIMITS.margin, width, height)
      const fade = new Set()
      for (const fix of uses) {
        const { pageWidth, pageHeight } = pageSize(fix)
        const box = placeObject({ ...fix.pic.el, x: fix.pic.x, y: fix.pic.y }, keep0, width, height)
        for (const s of sidesToFade(sides, {
          box,
          keep: keep0,
          imgW: width,
          imgH: height,
          pageWidth,
          pageHeight,
        }))
          fade.add(s)
      }
      if (fade.size) alpha = fadeAlpha(alpha, width, height, [...fade])
      const box = alphaBox(alpha, width, height)
      const keep = trimBox(box, LIMITS.margin, width, height)
      const grid = alphaGrid(alpha, width, height, keep)
      const name = `${stem(original)}-cut.webp`
      let used = false
      for (const fix of uses) {
        const edit = maskedEdit(fix.pic, { name, keep, imgW: width, imgH: height, photo })
        // png.data still holds the model's alpha and, where it dropped a pixel, its colour
        const dropped = droppedContent(
          png.data,
          width,
          height,
          visibleRegion(fix.pic.el),
          circleMasked(fix.pic.el),
        )
        used =
          judge(fix, edit, grid, { ground: true, dropped }, { fade: [...fade], coverage }) || used
      }
      if (!used) continue
      for (let i = 0; i < alpha.length; i++) png.data[i * 4 + 3] = alpha[i]
      const trimmed = new PNG({ width: keep.width, height: keep.height })
      PNG.bitblt(png, trimmed, keep.x, keep.y, keep.width, keep.height, 0, 0)
      const webp = await encodeWebp(PNG.sync.write(trimmed), { mime: 'image/png', page })
      const fadeSpec = [...fade].map((s) => `${s}:${LIMITS.fade}`).join(',')
      const record = cutoutRecord(original, meta, {
        generator: cutoutGenerator(run, { fade: fadeSpec }),
        box: keep,
        createdAt: today(),
      })
      const size = /** @type {{ width: number, height: number }} */ (imageSize(webp, name))
      newAssets.push({
        after: original,
        name,
        file: webp,
        record: { ...record, width: size.width, height: size.height, bytes: webp.length },
      })
    }
  })
} else {
  // near-ground: one cut-out per original and shown part, within that part
  const taken = new Set(Object.keys(manifest))
  const lastOf = new Map() // original → the name its next cut-out record follows
  for (const name of Object.keys(manifest))
    if (manifest[name].method === 'cutout') lastOf.set(manifest[name].derivedFrom, name)
  const groups = new Map() // original → Map(shown key → { shown, uses })
  const reused = [] // { fix, name }
  for (const fix of fixes) {
    const meta = manifest[fix.src]
    const { pageWidth, pageHeight } = pageSize(fix)
    const shown = shownPixels(fix.pic, meta.width, meta.height, pageWidth, pageHeight)
    // a cut-out of this original whose kept box lies inside the shown part serves as it is
    const ready = Object.keys(manifest).find((n) => {
      const r = manifest[n]
      const b = r.cutoutBox
      return (
        r.method === 'cutout' &&
        r.derivedFrom === fix.src &&
        b.x >= shown.x &&
        b.y >= shown.y &&
        b.x + b.width <= shown.x + shown.width &&
        b.y + b.height <= shown.y + shown.height
      )
    })
    if (ready) {
      reused.push({ fix, name: ready })
      continue
    }
    if (!groups.has(fix.src)) groups.set(fix.src, new Map())
    const key = `${shown.x},${shown.y},${shown.width},${shown.height}`
    const g = groups.get(fix.src)
    if (!g.has(key)) g.set(key, { shown, uses: [] })
    g.get(key).uses.push(fix)
  }
  runModel([...groups.keys()])
  log(`model done; ${reused.length} pictures reuse a cut-out`)
  if (a['model-only']) process.exit(0)
  const decoded = await decodeAlpha(
    [...new Set(reused.map((r) => r.name))].map((n) => join(ASSETS_ROOT, 'img', n)),
  )
  const reusedBy = new Map([...new Set(reused.map((r) => r.name))].map((n, i) => [n, decoded[i]]))
  for (const { fix, name } of reused) {
    const meta = manifest[fix.src]
    const d = reusedBy.get(name)
    const edit = maskedEdit(fix.pic, {
      name,
      keep: manifest[name].cutoutBox,
      imgW: meta.width,
      imgH: meta.height,
      photo: meta.kind === 'photo',
    })
    judge(
      fix,
      edit,
      alphaGrid(d.grid.data, d.grid.width, d.grid.height),
      { ground: true },
      {
        reused: name,
      },
    )
  }
  await withBrowser(async (page) => {
    for (const [original, byShown] of groups) {
      const meta = manifest[original]
      const photo = meta.kind === 'photo'
      const run = JSON.parse(readFileSync(join(alphaDir, `${stem(original)}.json`), 'utf8'))
      const png = PNG.sync.read(readFileSync(join(alphaDir, `${stem(original)}.png`)))
      const { width: W, height: H } = png
      const full = new Uint8Array(W * H)
      for (let i = 0; i < full.length; i++) full[i] = png.data[i * 4 + 3]
      // the model's picture may differ in size from the record's (never so far): scale the boxes
      const sx = W / meta.width
      const sy = H / meta.height
      for (const { shown: s0, uses } of byShown.values()) {
        const shown = {
          x: Math.round(s0.x * sx),
          y: Math.round(s0.y * sy),
          width: Math.max(1, Math.round(s0.width * sx)),
          height: Math.max(1, Math.round(s0.height * sy)),
        }
        const skipAll = (reason) => {
          for (const fix of uses) skipped.push(skipOf(fix, reason))
        }
        const hidden = hiddenShare(full, W, H, shown)
        if (hidden > LIMITS.revealed) {
          skipAll(
            `${Math.round(hidden * 100)} % of the object lies outside the shown part (a detail)`,
          )
          continue
        }
        const { width: w, height: h } = shown
        const rgba = subImage(png.data, W, shown)
        let alpha = new Uint8Array(w * h)
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3]
        const coverage = alphaCoverage(alpha)
        const box0 = alphaBox(alpha, w, h)
        if (!box0 || coverage < LIMITS.objectMin || coverage > LIMITS.objectMax) {
          skipAll(
            `no clear object (the model kept ${Math.round(coverage * 100)} % of the shown part)`,
          )
          continue
        }
        // the dropped pixels keep the original colours: is what goes only ground?
        const dropped = droppedContent(rgba, w, h, { x0: 0, y0: 0, x1: 1, y1: 1 }, false)
        const toFull = (b) => ({
          x: b.x + shown.x,
          y: b.y + shown.y,
          width: b.width,
          height: b.height,
        })
        const sides = cutSides(alpha, w, h)
        const keep0 = trimBox(box0, LIMITS.margin, w, h)
        const fade = new Set()
        for (const fix of uses) {
          const { pageWidth, pageHeight } = pageSize(fix)
          const el = { ...fix.pic.el, x: fix.pic.x, y: fix.pic.y }
          const box = placeObject(el, toFull(keep0), W, H)
          for (const side of sidesToFade(sides, {
            box,
            keep: keep0,
            imgW: w,
            imgH: h,
            pageWidth,
            pageHeight,
          }))
            fade.add(side)
        }
        if (fade.size) alpha = fadeAlpha(alpha, w, h, [...fade])
        const keep = trimBox(alphaBox(alpha, w, h) ?? box0, LIMITS.margin, w, h)
        const grid = alphaGrid(alpha, w, h, keep)
        const name = cutoutName(original, taken)
        // the record's box is in the record's pixels
        const kept = toFull(keep)
        const keepRecord = {
          x: Math.round(kept.x / sx),
          y: Math.round(kept.y / sy),
          width: Math.round(kept.width / sx),
          height: Math.round(kept.height / sy),
        }
        let used = false
        for (const fix of uses) {
          const edit = maskedEdit(fix.pic, {
            name,
            keep: keepRecord,
            imgW: meta.width,
            imgH: meta.height,
            photo,
          })
          used =
            judge(
              fix,
              edit,
              grid,
              { ground: true, dropped },
              { fade: [...fade], coverage, hidden, shown: s0 },
            ) || used
        }
        if (!used) continue
        taken.add(name)
        const part = new PNG({ width: w, height: h })
        part.data = Buffer.from(rgba)
        for (let i = 0; i < alpha.length; i++) part.data[i * 4 + 3] = alpha[i]
        const trimmed = new PNG({ width: keep.width, height: keep.height })
        PNG.bitblt(part, trimmed, keep.x, keep.y, keep.width, keep.height, 0, 0)
        const webp = await encodeWebp(PNG.sync.write(trimmed), { mime: 'image/png', page })
        const fadeSpec = [...fade].map((side) => `${side}:${LIMITS.fade}`).join(',')
        const record = cutoutRecord(original, meta, {
          generator: cutoutGenerator(run, { fade: fadeSpec }),
          box: keepRecord,
          createdAt: today(),
        })
        const size = /** @type {{ width: number, height: number }} */ (imageSize(webp, name))
        newAssets.push({
          after: lastOf.get(original) ?? original,
          name,
          file: webp,
          record: { ...record, width: size.width, height: size.height, bytes: webp.length },
        })
        lastOf.set(original, name)
      }
    }
  })
}

/* ---- 3. the edits of each template ---- */
const lookNames = {}
for (const f of readdirSync(join(TEMPLATES_ROOT, 'looks', 'i18n'))) {
  const names = JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'looks', 'i18n', f), 'utf8'))[
    'shaped-pictures'
  ]
  if (names) lookNames[f.replace(/\.json$/, '')] = names
}
const tagNames = shapedTagNames(
  readdirSync(templatesDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(templatesDir, f), 'utf8'))),
  lookNames,
)
const edited = new Map() // slug → { text, ops, pages: Map(page → [boxes]) }
for (const slug of new Set(accepted.map((x) => x.fix.slug))) {
  const mine = accepted.filter((x) => x.fix.slug === slug)
  const t = mine[0].fix.t
  const ops = []
  const removed = new Set()
  const pages = new Map()
  for (const x of mine) {
    ops.push({ page: x.fix.page, id: x.fix.pic.el.id, set: x.set, unset: x.unset })
    const boxes = pages.get(x.fix.page) ?? []
    boxes.push(x.fix.pic, x.box)
    for (const r of x.rings) {
      boxes.push(r)
      const key = `${x.fix.page}/${r.el.id}`
      if (removed.has(key)) continue
      removed.add(key)
      ops.push({ page: x.fix.page, id: r.el.id, remove: true })
    }
    pages.set(x.fix.page, boxes)
  }
  if (check !== 'near-ground') ops.push(...lookEdits(applyEdits(t, ops), tagNames))
  const text = editText(texts.get(slug), ops)
  edited.set(slug, { text, ops, pages, category: t.category })
}

/* ---- 4. write, render, report ---- */
const plan = accepted.map((x) => ({
  template: x.fix.slug,
  category: x.fix.t.category,
  page: x.fix.page,
  id: x.fix.pic.el.id,
  src: x.fix.src,
  set: x.set,
  unset: x.unset,
  rings: x.rings.map((r) => r.el.id),
  ...x.metrics,
}))
writeFileSync(join(work, 'plan.json'), `${JSON.stringify(plan, null, 1)}\n`)
writeFileSync(join(work, 'skipped.json'), `${JSON.stringify(skipped, null, 1)}\n`)
writeFileSync(
  join(work, 'edits.json'),
  `${JSON.stringify(
    [...edited].map(([slug, e]) => ({ template: slug, category: e.category, ops: e.ops })),
    null,
    1,
  )}\n`,
)
const reasons = {}
for (const s of skipped) {
  const r = s.reason
    .replace(/\d+ %/, 'N %')
    .replace(/\(.*\)/, '')
    .replace(/text \S+/, 'text')
    .trim()
  reasons[r] = (reasons[r] ?? 0) + 1
}
const perCategory = {}
for (const x of plan) perCategory[x.category] = (perCategory[x.category] ?? 0) + 1
const summary = {
  check,
  pictures: plan.length,
  pages: new Set(plan.map((x) => `${x.template}#${x.page}`)).size,
  templates: edited.size,
  perCategory,
  lookDropped: [...edited.values()].filter((e) => e.ops.some((o) => o.removeItems?.[0] === 'looks'))
    .length,
  newAssets: newAssets.length,
  newBytes: newAssets.reduce((s, x) => s + x.file.length, 0),
  skipped: skipped.length,
  reasons,
}
writeFileSync(join(work, 'summary.json'), `${JSON.stringify(summary, null, 1)}\n`)
writeFileSync(
  join(work, 'skipped.txt'),
  skipped.map((s) => `${s.template} p${s.page} ${s.id} (${s.src}): ${s.reason}`).join('\n') + '\n',
)
log(JSON.stringify(summary))
if (!a.write) process.exit(0)

const renders = []
for (const [slug, e] of edited)
  for (const [page, boxes] of e.pages) renders.push({ slug, page, boxes, category: e.category })
renders.sort(
  (x, y) => x.category.localeCompare(y.category) || x.slug.localeCompare(y.slug) || x.page - y.page,
)
const renderDir = join(work, 'render')
if (a.render) await renderAll('before', (slug) => JSON.parse(texts.get(slug)))
for (const x of newAssets) writeFileUnshared(join(ASSETS_ROOT, 'img', x.name), x.file)
if (newAssets.length) insertManifestRecords(newAssets)
for (const [slug, e] of edited) writeFileSync(join(templatesDir, `${slug}.json`), e.text)
log(`wrote ${edited.size} templates, ${newAssets.length} pictures`)
if (a.render) {
  await renderAll('after', (slug) => JSON.parse(edited.get(slug).text))
  await writeSheets()
}

/* ---- helpers ---- */

/** the model's cut-out of each picture not yet in the alpha folder: one Python process per 5
 * pictures, so an interrupted run loses little and the next one resumes */
function runModel(names) {
  mkdirSync(alphaDir, { recursive: true })
  const todo = names.filter((n) => !existsSync(join(alphaDir, `${stem(n)}.json`)))
  for (let i = 0; i < todo.length; i += 5) {
    const chunk = todo.slice(i, i + 5)
    log(`model: ${i}/${todo.length} pictures`)
    const out = execFileSync(
      python,
      [
        '-I',
        join(here, 'cutout.py'),
        '--out-dir',
        alphaDir,
        '--model',
        model,
        ...chunk.map((n) => join(ASSETS_ROOT, 'img', n)),
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, OMP_NUM_THREADS: process.env.OMP_NUM_THREADS ?? '3' },
        stdio: ['ignore', 'pipe', 'inherit'],
        maxBuffer: 1 << 24,
      },
    )
    for (const line of out.trim().split('\n')) {
      const run = JSON.parse(line)
      writeFileSync(join(alphaDir, `${stem(run.in.split('/').pop())}.json`), `${line}\n`)
    }
  }
}

function pageSize(fix) {
  return {
    pageWidth: fix.t.width,
    pageHeight: fix.t.pages[fix.page - 1].height ?? fix.t.height,
  }
}

function skipOf(fix, reason) {
  return {
    template: fix.slug,
    category: fix.t.category,
    page: fix.page,
    id: fix.pic.el.id,
    src: fix.src,
    reason,
  }
}

/** check the new place; keep the edit when it passes. Returns whether it did. */
function judge(fix, edit, grid, { ground, dropped = 0 }, extra) {
  const { pageWidth, pageHeight } = pageSize(fix)
  const texts = fix.flat
    .filter((f) => f.el.type === 'text')
    .map((f) => ({ id: f.el.id, x: f.x, y: f.y, width: f.width, height: f.height }))
  const old = {
    x: fix.pic.x,
    y: fix.pic.y,
    width: fix.pic.width,
    height: fix.pic.height,
    ellipse: circleMasked(fix.pic.el),
    ground,
  }
  const assessed = {
    ...assessPlacement({ grid, box: edit.box, old, texts, pageWidth, pageHeight }),
    dropped,
  }
  const problem = placementProblem(assessed)
  if (problem) {
    skipped.push({ ...skipOf(fix, problem), assessed })
    return false
  }
  accepted.push({
    fix,
    set: edit.set,
    unset: edit.unset,
    box: edit.box,
    rings:
      check === 'near-ground' ? backingsBehind(fix.pic, fix.flat) : ringsAround(fix.pic, fix.flat),
    metrics: { assessed, ...extra },
  })
  return true
}

/** each picture's size, alpha box (alpha ≥ 32) and alpha grid (max of each cell, ≤ 400 a side) */
async function decodeAlpha(paths) {
  if (!paths.length) return []
  return withBrowser(async (page) => {
    const out = []
    for (const path of paths) {
      const data = readFileSync(path).toString('base64')
      const r = await page.evaluate(
        async ({ data }) => {
          const blob = await (await fetch(`data:image/webp;base64,${data}`)).blob()
          const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none' })
          const c = new OffscreenCanvas(bmp.width, bmp.height)
          const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d'))
          ctx.drawImage(bmp, 0, 0)
          const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data
          const W = bmp.width
          const H = bmp.height
          const k = Math.min(1, 400 / Math.max(W, H))
          const gw = Math.max(1, Math.round(W * k))
          const gh = Math.max(1, Math.round(H * k))
          const grid = new Array(gw * gh).fill(0)
          let x0 = W
          let y0 = H
          let x1 = -1
          let y1 = -1
          for (let y = 0; y < H; y++) {
            const j = Math.min(gh - 1, Math.floor((y / H) * gh))
            for (let x = 0; x < W; x++) {
              const al = px[(y * W + x) * 4 + 3]
              const i = Math.min(gw - 1, Math.floor((x / W) * gw))
              if (al > grid[j * gw + i]) grid[j * gw + i] = al
              if (al < 32) continue
              if (x < x0) x0 = x
              if (x > x1) x1 = x
              if (y < y0) y0 = y
              y1 = y
            }
          }
          const box = x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
          return { width: W, height: H, box, grid: { width: gw, height: gh, data: grid } }
        },
        { data },
      )
      r.grid.data = Uint8Array.from(r.grid.data)
      out.push(r)
    }
    return out
  })
}

/** render each changed page (before or after) small; a long page around the changed pictures */
async function renderAll(side, templateOf) {
  log(`render ${side}: ${renders.length} pages`)
  // --render-width: each page at the scale (0.25 to 2, in steps of 0.05) that makes it about
  // that many pixels wide, one render browser per scale; else --scale (0.25 by default)
  const scaleOf = (slug) =>
    a['render-width']
      ? Math.min(
          2,
          Math.max(
            0.25,
            Math.round((Number(a['render-width']) / templateOf(slug).width) * 20) / 20,
          ),
        )
      : a.scale
        ? Number(a.scale)
        : 0.25
  const byScale = new Map()
  for (const r of renders) {
    const k = scaleOf(r.slug)
    byScale.set(k, [...(byScale.get(k) ?? []), r])
  }
  for (const [scale, group] of byScale) await renderGroup(group, scale)
  async function renderGroup(group, deviceScaleFactor) {
    await withRenderPage(
      async (page) => {
        let last = null
        let t = null
        for (const r of group) {
          if (r.slug !== last) {
            t = inlineAssetsForRender(templateOf(r.slug))
            last = r.slug
          }
          const height = t.pages[r.page - 1].height ?? t.height
          await page.setViewportSize({ width: t.width, height })
          try {
            await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx, {}), [t, r.page - 1])
            const at = await page.locator('#artboard-page').boundingBox()
            let y = 0
            let h = height
            if (height > t.width * 1.6) {
              // a long page: a window around what changed
              const top = Math.min(...r.boxes.map((b) => b.y))
              const bottom = Math.max(...r.boxes.map((b) => b.y + b.height))
              h = Math.max(t.width * 1.2, bottom - top + 80)
              y = Math.max(0, Math.min(height - h, (top + bottom) / 2 - h / 2))
              h = Math.min(h, height - y)
            }
            const file = join(renderDir, side, r.slug, `p${r.page}.jpg`)
            mkdirSync(dirname(file), { recursive: true })
            await page.screenshot({
              path: file,
              type: 'jpeg',
              quality: 80,
              clip: {
                x: at.x,
                y: at.y + y * (at.height / height),
                width: at.width,
                height: h * (at.height / height),
              },
            })
          } catch (err) {
            log(`${r.slug} p${r.page}: ${/** @type {Error} */ (err).message}`)
          }
        }
      },
      { deviceScaleFactor },
    )
  }
}

/** contact sheets: 24 changed pages each, before beside after */
async function writeSheets() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  const url = (side, r) => pathToFileURL(join(renderDir, side, r.slug, `p${r.page}.jpg`)).href
  const sheets = []
  for (let i = 0; i < renders.length; i += 24) sheets.push(renders.slice(i, i + 24))
  await withBrowser(async (page) => {
    await page.setViewportSize({ width: 2400, height: 3000 })
    for (const [n, cells] of sheets.entries()) {
      const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#fff;font:14px/1.2 sans-serif}
.grid{display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(6,1fr);width:2400px;height:3000px;gap:6px;padding:6px;box-sizing:border-box}
.cell{display:flex;flex-direction:column;border:2px solid #333;min-height:0;overflow:hidden}
.label{background:#111;color:#fff;padding:3px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.label b{color:#ffd84a}
.body{flex:1;display:flex;gap:4px;padding:4px;min-height:0;background:#bbb}
.body div{flex:1;min-width:0;display:flex;align-items:center;justify-content:center}
img{width:100%;height:100%;object-fit:contain;display:block}
</style><div class="grid">${cells
        .map(
          (r, k) =>
            `<div class="cell"><div class="label"><b>${n * 24 + k + 1}</b> ${esc(r.slug)} p${r.page}</div><div class="body"><div><img src="${url('before', r)}"></div><div><img src="${url('after', r)}"></div></div></div>`,
        )
        .join('')}</div>`
      const file = join(work, `sheet-${String(n + 1).padStart(2, '0')}.html`)
      writeFileSync(file, html)
      await page.goto(pathToFileURL(file).href)
      await page.waitForFunction(() => [...document.images].every((i) => i.complete))
      await page.screenshot({ path: file.replace(/\.html$/, '.jpg'), type: 'jpeg', quality: 82 })
    }
  })
  log(`${sheets.length} contact sheets in ${work}`)
}
