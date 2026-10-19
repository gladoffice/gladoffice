#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Cut a share of the catalogue's plain rectangular pictures to shapes that suit each
 * template's mood (TASTE.md §11; AUTHORING.md, shaped pictures). The rules live in
 * shape-pictures-core.mjs.
 *   node tools/images/shape-pictures.mjs --dry-run [--ratio 0.5] [--ids a,b]
 *   node tools/images/shape-pictures.mjs --sample 24 --out <dir> [--ratio 1] [--ids a,b]
 *   node tools/images/shape-pictures.mjs --write --ids a,b [--ratio 0.5]   (--all for every template)
 * --border auto|palette|white|none  a thin ring on shaped pictures that have no border
 *   (default auto: the palette colour that stands out from the page, else white)
 * --sample writes modified copies of n templates (spread over categories and moods) plus
 * samples.json to --out, for rendering; --write changes templates/*.json in place.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { parseArgs } from './lib.mjs'
import {
  applyChoices,
  applyChoicesToText,
  chooseShapes,
  findCandidates,
  hash,
  selectByRatio,
  templateMood,
} from './shape-pictures-core.mjs'

const TEMPLATES_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

const a = parseArgs(process.argv.slice(2))
const ratio = a.ratio === undefined ? (a.write ? 0.5 : 1) : Number(a.ratio)
const borderMode = a.border ?? 'auto'
if (!(ratio >= 0 && ratio <= 1)) throw new Error('--ratio takes a number from 0 to 1')
if (!['auto', 'none', 'white', 'palette'].includes(borderMode))
  throw new Error('--border takes auto, palette, white or none')
if (a.write && !a.ids && !a.all)
  throw new Error('--write changes templates: name them with --ids, or pass --all')
if (a.sample && !a.out) throw new Error('--sample needs --out <dir>')

/** whether a WebP file carries an alpha channel (VP8X flag or VP8L header bit) */
function webpAlpha(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP')
    return false
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return (buf[20] & 0x10) !== 0
  if (chunk === 'VP8L') return ((buf.readUInt32LE(21) >>> 28) & 1) === 1
  return false
}

const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'manifest.json'), 'utf8')).assets
const assets = {}
for (const [name, entry] of Object.entries(manifest)) {
  let alpha = false
  if (name.endsWith('.webp')) {
    const buf = readFileSync(join(ASSETS_ROOT, 'img', name)).subarray(0, 32)
    alpha = webpAlpha(buf)
  } else if (name.endsWith('.png')) alpha = true // be safe: PNGs are mostly cut-outs
  assets[name] = { ...entry, alpha }
}

const dir = join(TEMPLATES_ROOT, 'templates')
const wanted = a.ids ? new Set(String(a.ids).split(',')) : null
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .filter((f) => !wanted || wanted.has(f.replace(/\.json$/, '')))
const templates = files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))

let pictures = 0
const rejects = new Map()
const all = []
const moods = new Map()
for (const t of templates) {
  const found = findCandidates(t, { assets })
  pictures += found.candidates.length + found.rejects.length
  for (const r of found.rejects) rejects.set(r.reason, (rejects.get(r.reason) ?? 0) + 1)
  all.push(...found.candidates)
  moods.set(t.id, templateMood(t))
}
const chosen = selectByRatio(all, ratio)
const perTemplate = new Map()
for (const c of chosen) perTemplate.set(c.templateId, [...(perTemplate.get(c.templateId) ?? []), c])
const byId = new Map(templates.map((t) => [t.id, t]))
const choices = new Map()
for (const [id, picks] of perTemplate) choices.set(id, chooseShapes(byId.get(id), picks))

const count = (list, key) => {
  const m = new Map()
  for (const x of list) m.set(key(x), (m.get(key(x)) ?? 0) + 1)
  return [...m].sort((x, y) => y[1] - x[1])
}
const table = (rows) => rows.map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`).join('\n')

if (a['dry-run'] || (!a.write && !a.sample)) {
  const shapes = [...choices.values()].flatMap((m) => [...m.values()])
  const pages = new Set(all.map((c) => `${c.templateId}/${c.pageIndex}`))
  console.log(
    `${templates.length} templates, ${pictures} pictures: ${all.length} candidates ` +
      `(${((100 * all.length) / pictures).toFixed(1)} %) on ${pages.size} pages of ` +
      `${new Set(all.map((c) => c.templateId)).size} templates`,
  )
  console.log(`\nwhy the others are not:\n${table([...rejects].sort((x, y) => y[1] - x[1]))}`)
  console.log(`\ncandidates per category:\n${table(count(all, (c) => c.category))}`)
  console.log(`\ncandidates per mood:\n${table(count(all, (c) => moods.get(c.templateId)))}`)
  console.log(
    `\nat --ratio ${ratio}: ${chosen.length} pictures in ${perTemplate.size} templates` +
      `\nshape mix:\n${table(count(shapes, (s) => s.shape))}`,
  )
}

/** n templates with a shaped picture on page 1, round-robin over categories and moods */
function pickSamples(n) {
  const firstPage = [...perTemplate].filter(([, cs]) => cs.some((c) => c.pageIndex === 0))
  const byCategory = new Map()
  for (const [id] of firstPage) {
    const cat = byId.get(id).category
    byCategory.set(cat, [...(byCategory.get(cat) ?? []), id])
  }
  for (const ids of byCategory.values()) {
    ids.sort((x, y) => hash(`sample/${x}`) - hash(`sample/${y}`))
    // alternate moods inside a category
    const byMood = new Map()
    for (const id of ids) byMood.set(moods.get(id), [...(byMood.get(moods.get(id)) ?? []), id])
    const lanes = [...byMood.values()]
    ids.length = 0
    for (let i = 0; lanes.some((l) => i < l.length); i++)
      for (const l of lanes) if (i < l.length) ids.push(l[i])
  }
  const cats = [...byCategory.keys()].sort(
    (x, y) => byCategory.get(y).length - byCategory.get(x).length,
  )
  const out = []
  for (let round = 0; out.length < n && cats.some((c) => byCategory.get(c).length > round); round++)
    for (const c of cats)
      if (out.length < n && byCategory.get(c)[round]) out.push(byCategory.get(c)[round])
  return out
}

if (a.sample) {
  const out = resolve(String(a.out))
  mkdirSync(out, { recursive: true })
  const ids = pickSamples(Number(a.sample))
  const list = []
  for (const id of ids) {
    const t = byId.get(id)
    writeFileSync(
      join(out, `${id}.json`),
      `${JSON.stringify(applyChoices(t, choices.get(id), { borderMode }), null, 2)}\n`,
    )
    const first = perTemplate.get(id).filter((c) => c.pageIndex === 0)
    const pictures = first.map((c) => ({
      id: c.el.id,
      shape: choices.get(id).get(`${c.pageId}/${c.el.id}`).shape,
      box: c.box,
    }))
    const shapes = pictures.map((p) => p.shape)
    list.push({ id, category: t.category, mood: moods.get(id), shapes, pictures })
  }
  writeFileSync(join(out, 'samples.json'), `${JSON.stringify(list, null, 2)}\n`)
  for (const s of list)
    console.log(
      `  ${s.category.padEnd(18)} ${s.mood.padEnd(8)} ${s.shapes.join(', ').padEnd(20)} ${s.id}`,
    )
  console.log(`✓ ${list.length} samples in ${out}`)
}

if (a.write) {
  // edit the text in place: the files are not all formatted alike, and only the shaped
  // pictures' keys may change
  for (const [id, m] of choices) {
    const file = join(dir, `${id}.json`)
    writeFileSync(
      file,
      applyChoicesToText(readFileSync(file, 'utf8'), byId.get(id), m, { borderMode }),
    )
  }
  console.log(`✓ shaped ${chosen.length} pictures in ${choices.size} templates`)
}
