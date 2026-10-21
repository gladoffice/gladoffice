#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Report pictures that should probably be cut-outs (IMAGES.md, Cut-outs). Report only:
 * it never edits a template.
 *   node tools/images/cutout-candidates.mjs --out <candidates.json> [--sample 200] [--sample-masked 60]
 *     [--seed 1] [--near 0,20] [--alpha-dir <dir>] [--dir <templates dir>] [--ids a,b]
 * Checks, per picture (role picture, a raster asset):
 *   masked-object  a circle, ellipse, rounded or shape mask around an object on a plain
 *                  ground (the rim inside the mask is uniform and the middle differs);
 *   circled-cutout a picture that is already transparent, in a circle, ellipse or shape
 *                  mask, or with a circle or ellipse shape right behind it;
 *   near-ground    the picture's edge colour is close to the colour beside it on the page
 *                  (CIE76 ΔE 0–20 on its closest side inside the page), unless the
 *                  picture's library subject is a scene (a city, people, a landscape);
 *   cut-subject    with --sample N: N pictures whose crop hides part of them are cut out
 *                  (the model) and flagged when the crop cuts through the object.
 *   masked-object-model  with --sample-masked M: M masked pictures cut out; flagged when
 *                  the model finds an object filling 10–90 % of the mask.
 * The pixels are measured in Python (cutout-measure.py; cutout.py for --sample), with
 * GLADOFFICE_CUTOUT_PYTHON as for cutout.mjs.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { TEMPLATES_ROOT } from '../lib/browser.mjs'
import {
  deltaE,
  framedBy,
  groundAt,
  hexToLab,
  innerSides,
  regionUnder,
  visibleRegion,
  visibleWindow,
} from './cutout-core.mjs'
import { parseArgs } from './lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const a = parseArgs(process.argv.slice(2))
if (!a.out) {
  console.error('usage: cutout-candidates.mjs --out <candidates.json> [--sample 200] [--seed 1]')
  process.exit(2)
}
const python = process.env.GLADOFFICE_CUTOUT_PYTHON ?? 'python3'
const T = {
  uniform: 0.7,
  uniformNamed: 0.5,
  centre: 15,
  near: a.near ? String(a.near).split(',').map(Number) : [0, 20],
  hidden: 0.05,
}
// near-ground is about objects on a ground: scenes (places, views, people) are left out;
// these groups held 8 of the 10 false hits in the 40-page precision check (2026-10-21)
const SCENE_SUBJECTS =
  /^(city|people)\/|^nature\/(sea-coast|countryside|mountains-water|sky-weather)|^sport\/outdoors|^business\/industry/
// a subject that is itself a shaped or framed object (the owner's examples: a frame, a tray, a bowl)
const SHAPED =
  /\b(frame|framed|tray|bowl|plate|dish|saucer|box|crate|tile|card|book|notebook|mirror|canvas|print|polaroid|basket|jar|jug|vase|pot|cup|mug|clock|coin|medal|badge|bottle|tin|package|parcel|envelope|cake|pie|wreath|lantern)\b/i

const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
const library = JSON.parse(readFileSync(join(ASSETS_ROOT, 'library.json'), 'utf8')).pictures

/** every artwork picture of the catalogue with its page context */
const pictures = []
const circled = []
const dir = a.dir ?? join(TEMPLATES_ROOT, 'templates')
const only = a.ids ? new Set(String(a.ids).split(',')) : null
for (const file of readdirSync(dir).sort()) {
  if (!file.endsWith('.json') || (only && !only.has(file.replace(/\.json$/, '')))) continue
  const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  t.pages.forEach((page, p) => {
    const flat = []
    const walk = (els, dx, dy) => {
      for (const e of els ?? []) {
        const abs = { ...e, x: e.x + dx, y: e.y + dy }
        flat.push(abs)
        if (e.children) walk(e.children, abs.x, abs.y)
      }
    }
    walk(page.elements, 0, 0)
    const pageW = t.width
    const pageH = page.height ?? t.height
    flat.forEach((el, z) => {
      if (el.type !== 'image' || el.role !== 'picture' || !el.src?.startsWith('asset:')) return
      const name = el.src.slice(6)
      if (!/\.(webp|png|jpg)$/.test(name) || !manifest[name]) return
      const mask = el.mask ?? (el.radius === 'circle' ? 'circle' : el.radius > 0 ? 'radius' : null)
      if (library[name]?.cutout || manifest[name].method === 'cutout') {
        // already transparent: only the circle around it can be wrong
        const frame = framedBy(el, flat.slice(0, z))
        if ((mask && mask !== 'radius') || frame)
          circled.push({
            template: t.id ?? file.replace(/\.json$/, ''),
            category: t.category,
            page: p + 1,
            id: el.id,
            name,
            mask,
            frame: frame?.id,
          })
        return
      }
      const shown = mask
        ? { box: el, bands: {} }
        : visibleWindow(el, flat.slice(z + 1), pageW, pageH)
      if (!shown) return
      pictures.push({
        template: t.id ?? file.replace(/\.json$/, ''),
        category: t.category,
        page: p + 1,
        id: el.id,
        name,
        el,
        mask,
        sides: innerSides(shown.box, pageW, pageH),
        window: shown,
        below: flat.slice(0, z),
        background: page.background,
      })
    })
  })
}
console.error(`${pictures.length} pictures`)

const work = mkdtempSync(join(tmpdir(), 'gladoffice-candidates-'))
try {
  // check 3 needs the model: a seeded sample of the pictures whose crop hides some of them
  const sample = new Set()
  const sampleInfo = {}
  if (a.sample || a['sample-masked']) {
    const cropped = pictures.filter((pic) => {
      const r = visibleRegion(pic.el)
      return !pic.mask && (r.x1 - r.x0) * (r.y1 - r.y0) < 0.92
    })
    const masked = pictures.filter((pic) => pic.mask && pic.mask !== 'radius')
    let seed = Number(a.seed ?? 1)
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (const [pool, n] of [
      [[...cropped], Number(a.sample ?? 0)],
      [[...masked], Number(a['sample-masked'] ?? 0)],
    ]) {
      const want = sample.size + n
      while (sample.size < want && pool.length)
        sample.add(pool.splice(Math.floor(rand() * pool.length), 1)[0])
    }
    const names = [...new Set([...sample].map((pic) => pic.name))]
    const alphaDir = a['alpha-dir'] ?? join(work, 'alpha')
    mkdirSync(alphaDir, { recursive: true })
    const start = Date.now()
    execFileSync(
      python,
      [
        '-I',
        join(here, 'cutout.py'),
        '--out-dir',
        alphaDir,
        ...names.map((n) => join(ASSETS_ROOT, 'img', n)),
      ],
      { stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 26 },
    )
    const seconds = (Date.now() - start) / 1000
    console.error(`cut out ${names.length} pictures in ${seconds.toFixed(0)} s`)
    for (const pic of sample) pic.alpha = join(alphaDir, pic.name.replace(/\.[a-z]+$/, '.png'))
    Object.assign(sampleInfo, {
      pictures: sample.size,
      uniquePictures: names.length,
      croppedPool: cropped.length,
      maskedPool: masked.length,
      seconds,
      secondsPerPicture: Math.round((seconds / names.length) * 10) / 10,
    })
  }

  const jobs = pictures.map((pic, i) => ({
    key: i,
    path: join(ASSETS_ROOT, 'img', pic.name),
    region: pic.mask ? visibleRegion(pic.el) : regionUnder(pic.el, pic.window.box),
    ellipse: pic.mask !== null && pic.mask !== 'radius',
    ...(pic.alpha ? { alpha: pic.alpha } : {}),
  }))
  writeFileSync(join(work, 'jobs.json'), JSON.stringify(jobs))
  const start = Date.now()
  execFileSync(
    python,
    ['-I', join(here, 'cutout-measure.py'), join(work, 'jobs.json'), join(work, 'm.json')],
    {
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  )
  console.error(`measured in ${((Date.now() - start) / 1000).toFixed(0)} s`)
  const measured = JSON.parse(readFileSync(join(work, 'm.json'), 'utf8'))

  const flagged = new Map()
  const nearAll = []
  const hasCheck = (pic, check) =>
    flagged
      .get(`${pic.template}#${pic.page}`)
      ?.pictures.some((x) => x.id === pic.id && x.checks.includes(check))
  const counts = { pictures: pictures.length, byCheck: {}, byCategory: {} }
  for (const m of measured) {
    const pic = pictures[m.key]
    if (m.error || m.transparent > 0.08) continue
    const checks = []
    const metrics = {}
    const subject = manifest[pic.name].prompt ?? manifest[pic.name].description ?? ''
    if (pic.mask && m.ring && m.centre !== undefined) {
      const named = SHAPED.test(subject.match(/Subject:[^.]*\./i)?.[0] ?? subject.slice(0, 200))
      metrics.ring = m.ring.uniform
      metrics.centre = m.centre
      if (named) metrics.shapedSubject = true
      if (
        m.centre >= T.centre &&
        (m.ring.uniform >= T.uniform || (named && m.ring.uniform >= T.uniformNamed))
      )
        checks.push('masked-object')
    }
    // near-ground: the colour along each side inside the page against the colour behind it
    const de = []
    const bySide = {}
    for (const side of pic.sides) {
      const ground = pic.window.bands[side] ?? groundBeside(pic, side)
      if (!ground) continue
      const edge = pic.mask && pic.mask !== 'radius' && m.ring ? m.ring.lab : m.sides[side]
      bySide[side] = deltaE(edge, hexToLab(ground))
      de.push(bySide[side])
    }
    if (de.length) metrics.sides = bySide
    if (de.length) {
      // the closest side is where a near-same ground shows
      const closest = Math.min(...de)
      metrics.groundDeltaE = closest
      if (!SCENE_SUBJECTS.test(library[pic.name]?.subject ?? ''))
        nearAll.push({ key: `${pic.template}#${pic.page}`, de: closest })
      const scene = SCENE_SUBJECTS.test(library[pic.name]?.subject ?? '')
      if (scene) metrics.scene = true
      if (!scene && closest >= T.near[0] && closest <= T.near[1]) checks.push('near-ground')
    }
    if (m.object) {
      metrics.object = m.object
      if (
        !pic.mask &&
        m.object.cut.length &&
        m.object.hidden >= T.hidden &&
        m.object.coverage < 0.6
      )
        checks.push('cut-subject')
      // the model finds one object inside the mask, with ground around it
      if (pic.mask && m.object.inMask >= 0.1 && m.object.inMask <= 0.9)
        checks.push('masked-object-model')
    }
    if (!checks.length) continue
    const key = `${pic.template}#${pic.page}`
    if (!flagged.has(key))
      flagged.set(key, {
        template: pic.template,
        category: pic.category,
        page: pic.page,
        pictures: [],
      })
    flagged.get(key).pictures.push({ id: pic.id, src: pic.name, mask: pic.mask, checks, metrics })
  }
  for (const c of circled) {
    const key = `${c.template}#${c.page}`
    if (!flagged.has(key))
      flagged.set(key, { template: c.template, category: c.category, page: c.page, pictures: [] })
    flagged.get(key).pictures.push({
      id: c.id,
      src: c.name,
      mask: c.mask,
      checks: ['circled-cutout'],
      metrics: c.frame ? { frame: c.frame } : {},
    })
  }
  for (const page of flagged.values()) {
    const cat = (counts.byCategory[page.category] ??= { pages: 0 })
    cat.pages++
    const seen = new Set(page.pictures.flatMap((p) => p.checks))
    for (const c of seen) {
      counts.byCheck[c] = (counts.byCheck[c] ?? 0) + 1
      cat[c] = (cat[c] ?? 0) + 1
    }
  }
  counts.pages = flagged.size
  // near-ground pages at other thresholds, to judge the cut-off
  counts.nearGroundAt = {}
  for (const limit of [5, 10, 15, 20, 25]) {
    const pages = new Set()
    for (const page of nearAll) if (page.de <= limit) pages.add(page.key)
    counts.nearGroundAt[limit] = pages.size
  }
  counts.templates = new Set([...flagged.values()].map((p) => p.template)).size
  counts.uniquePictures = new Set(
    [...flagged.values()].flatMap((p) => p.pictures.map((x) => x.src)),
  ).size
  const report = {
    generatedAt: new Date().toISOString(),
    thresholds: T,
    ...(sample.size
      ? {
          sample: {
            ...sampleInfo,
            cutSubject: [...sample].filter((p) => !p.mask && hasCheck(p, 'cut-subject')).length,
            maskedObjectModel: [...sample].filter(
              (p) => p.mask && hasCheck(p, 'masked-object-model'),
            ).length,
            maskedObjectPixels: [...sample].filter((p) => p.mask && hasCheck(p, 'masked-object'))
              .length,
          },
        }
      : {}),
    counts,
    pages: [...flagged.values()],
  }
  writeFileSync(a.out, `${JSON.stringify(report, null, 1)}\n`)
  console.error(JSON.stringify(counts, null, 1))
} finally {
  rmSync(work, { recursive: true, force: true })
}

/** the colour just outside a side of the picture (the middle of the side, else a quarter) */
function groundBeside(pic, side) {
  const { x, y, width: w, height: h } = pic.window.box
  const points = [0.5, 0.25, 0.75].map((f) =>
    side === 'top'
      ? [x + w * f, y - 3]
      : side === 'bottom'
        ? [x + w * f, y + h + 3]
        : side === 'left'
          ? [x - 3, y + h * f]
          : [x + w + 3, y + h * f],
  )
  for (const [px, py] of points) {
    const g = groundAt(px, py, pic.below, pic.background)
    if (g) return g
  }
  return null
}
