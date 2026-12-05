#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Scan the templates for small labels beside a large value and report them; changes no
 * template (rules and classes: ../scripts/label-sizes-core.mjs, TASTE.md, Type, Minimum sizes).
 *
 *   node tools/label-sizes.mjs scan   --out DIR [--ids a,b] [--category c,d] [--limit N] [--seed N]
 *   node tools/label-sizes.mjs render --out DIR [--a 30] [--b 10] [--seed N]
 *
 * scan:   report.json and report.csv (every class A and B label), counts.json and counts.md
 *         (per category: templates and labels), c-sample.json (20 random small texts left
 *         alone and why). Text widths are measured in the artboard harness with the hosted
 *         faces (the editor's own measurer), headless.
 * render: before/after pairs of random class A and B templates with the proposed sizes
 *         applied in memory (never saved), as side-by-side WebP, and a contact sheet per class.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  viewportOf,
  withRenderPage,
} from './lib/browser.mjs'
import {
  applyProposals,
  finishLabel,
  markPartialSets,
  measureSpec,
  scanTemplate,
} from '../scripts/label-sizes-core.mjs'

const [command, ...rest] = process.argv.slice(2)
const opt = (k, fallback) => {
  const i = rest.indexOf(k)
  return i >= 0 ? rest[i + 1] : fallback
}
const out = opt('--out')
if (!['scan', 'render'].includes(command) || !out) {
  console.error(
    'usage: node tools/label-sizes.mjs scan --out DIR [--ids a,b] [--category c,d] [--limit N] [--seed N]\n' +
      '       node tools/label-sizes.mjs render --out DIR [--a 30] [--b 10] [--seed N]',
  )
  process.exit(2)
}
mkdirSync(out, { recursive: true })

const DIR = join(TEMPLATES_ROOT, 'templates')
const readTemplate = (id) => JSON.parse(readFileSync(join(DIR, `${id}.json`), 'utf8'))

/** a small seeded generator (mulberry32), so a run can be repeated */
function random(seed) {
  let a = Number(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = random(opt('--seed', '1'))
const pick = (list, n) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, n)
}

/** natural text widths (px) of label specs, measured with the editor's measurer and faces */
async function measureWidths(specs) {
  const base = `/@fs${join(TEMPLATES_ROOT, '..', 'artboard', 'src')}`
  const widths = new Map()
  const keys = [...specs.keys()]
  await withRenderPage(async (page) => {
    const BATCH = 400
    for (let i = 0; i < keys.length; i += BATCH) {
      const batch = keys.slice(i, i + BATCH).map((k) => specs.get(k))
      const got = await page.evaluate(
        async ({ els, base }) => {
          const { loadTextFonts, pretextMeasurer } = await import(`${base}/keep/measure.ts`)
          const { textLayout } = await import(`${base}/keep/fit.ts`)
          await loadTextFonts([{ elements: els }])
          await document.fonts.ready
          const m = await pretextMeasurer()
          return els.map((el) => {
            try {
              return textLayout({ ...el, width: 100000 }, m).width
            } catch {
              return null
            }
          })
        },
        { els: batch, base },
      )
      keys.slice(i, i + BATCH).forEach((k, j) => widths.set(k, got[j] ?? Number.NaN))
      process.stderr.write(`\r  measured ${Math.min(i + BATCH, keys.length)} / ${keys.length}`)
    }
  })
  process.stderr.write('\n')
  return widths
}

async function scan() {
  const only = opt('--ids')?.split(',')
  const cats = opt('--category')?.split(',')
  let ids =
    only ??
    readdirSync(DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort()
  const limit = Number(opt('--limit', 0))
  const labels = []
  const smalls = []
  const categories = {}
  let scanned = 0
  for (const id of ids) {
    const t = readTemplate(id)
    if (cats && !cats.includes(t.category)) continue
    if (limit && scanned >= limit) break
    scanned++
    categories[t.category] ??= { templates: 0, small: 0 }
    categories[t.category].templates++
    const r = scanTemplate(t)
    for (const l of r.labels) labels.push({ template: id, category: t.category, ...l })
    for (const s of r.small) smalls.push({ template: id, category: t.category, ...s })
    categories[t.category].small += r.small.length + r.labels.length
  }
  console.error(
    `scanned ${scanned} templates: ${labels.length} paired labels, ${smalls.length} other small texts`,
  )

  const specs = new Map()
  for (const l of labels) {
    l.key = JSON.stringify(measureSpec(l))
    if (!specs.has(l.key)) specs.set(l.key, JSON.parse(l.key))
  }
  const widths = specs.size ? await measureWidths(specs) : new Map()
  const done = markPartialSets(
    labels.map((l) => {
      const f = finishLabel(l, widths.get(l.key))
      delete f.key
      return f
    }),
  )

  const rows = done.map((l) => ({
    class: l.class,
    template: l.template,
    category: l.category,
    page: l.page + 1,
    index: l.path.join('.'),
    id: l.id,
    text: l.text,
    size: l.size,
    font: l.family,
    partner: l.partner.text,
    partnerSize: l.partner.size,
    pairing: l.pairing,
    proposed: l.proposed,
    // the value's size over the label's proposed size: under 1.4 the hierarchy gets thin
    valueRatio: Math.round((100 * l.partner.size) / l.proposed) / 100,
    // an A label whose same-style siblings on the page are not all A
    partialSet: l.partial === true,
    repeated: l.repeated,
    boxW: Math.round(l.boxW),
    textW: Math.round(l.textWidth),
    reasons: l.reasons.join('; '),
  }))
  writeFileSync(join(out, 'report.json'), JSON.stringify(rows, null, 1))
  const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
  const header = Object.keys(rows[0] ?? { class: 0 })
  writeFileSync(
    join(out, 'report.csv'),
    [header.join(','), ...rows.map((r) => header.map((h) => csv(r[h])).join(','))].join('\n') +
      '\n',
  )

  // counts per category
  const counts = {}
  for (const [cat, c] of Object.entries(categories))
    counts[cat] = {
      templates: c.templates,
      smallTexts: c.small,
      A: { templates: new Set(), labels: 0 },
      B: { templates: new Set(), labels: 0 },
    }
  for (const r of rows) {
    const c = counts[r.category][r.class]
    c.templates.add(r.template)
    c.labels++
  }
  const total = { A: { templates: new Set(), labels: 0 }, B: { templates: new Set(), labels: 0 } }
  for (const r of rows) {
    total[r.class].templates.add(r.template)
    total[r.class].labels++
  }
  const plain = (c) => ({ templates: c.templates.size, labels: c.labels })
  const thin = rows.filter((r) => r.class === 'A' && r.valueRatio < 1.4)
  const partial = rows.filter((r) => r.partialSet)
  const summary = {
    partialSetA: {
      templates: new Set(partial.map((r) => r.template)).size,
      labels: partial.length,
    },
    thinHierarchyA: { templates: new Set(thin.map((r) => r.template)).size, labels: thin.length },
    scanned,
    paired: rows.length,
    smallTexts: smalls.length + rows.length,
    total: { A: plain(total.A), B: plain(total.B) },
    categories: Object.fromEntries(
      Object.entries(counts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, c]) => [
          k,
          { templates: c.templates, smallTexts: c.smallTexts, A: plain(c.A), B: plain(c.B) },
        ]),
    ),
  }
  writeFileSync(join(out, 'counts.json'), JSON.stringify(summary, null, 1))
  const md = [
    '| category | templates | A templates | A labels | B templates | B labels |',
    '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(summary.categories).map(
      ([k, c]) =>
        `| ${k} | ${c.templates} | ${c.A.templates} | ${c.A.labels} | ${c.B.templates} | ${c.B.labels} |`,
    ),
    `| **all** | ${scanned} | ${summary.total.A.templates} | ${summary.total.A.labels} | ${summary.total.B.templates} | ${summary.total.B.labels} |`,
  ]
  writeFileSync(join(out, 'counts.md'), `${md.join('\n')}\n`)

  // why the small texts left alone were left alone, and 20 of them at random
  const leftAlone = (s) => ({
    template: s.template,
    category: s.category,
    page: s.page + 1,
    index: s.path.join('.'),
    id: s.id,
    text: s.text,
    size: s.size,
    why: s.why,
  })
  const why = {}
  for (const s of smalls) why[s.why] = (why[s.why] ?? 0) + 1
  const why2 = {}
  for (const r of rows)
    for (const x of r.reasons.split('; ').filter(Boolean))
      why2[x.replace(/meets .*/, 'meets another element')] =
        (why2[x.replace(/meets .*/, 'meets another element')] ?? 0) + 1
  writeFileSync(
    join(out, 'c-sample.json'),
    JSON.stringify(
      {
        reasons: Object.fromEntries(Object.entries(why).sort((a, b) => b[1] - a[1])),
        bReasons: why2,
        sample: pick(smalls, 20).map(leftAlone),
        // the small texts with nothing like a value beside them, the nearest to a label
        sampleNoValue: pick(
          smalls.filter((s) => s.why === 'no value beside it'),
          20,
        ).map(leftAlone),
      },
      null,
      1,
    ),
  )
  console.log(md.join('\n'))
}

/** the page to show for a template: the one with most labels of the class; its labels */
function shown(rows, cls) {
  const byTemplate = new Map()
  for (const r of rows.filter((r) => r.class === cls)) {
    const m = byTemplate.get(r.template) ?? new Map()
    m.set(r.page, [...(m.get(r.page) ?? []), r])
    byTemplate.set(r.template, m)
  }
  return byTemplate
}

async function render() {
  const rows = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
  const aTemplates = shown(rows, 'A')
  const bTemplates = shown(rows, 'B')
  // class B templates are shown where they have no A label
  const bOnly = [...bTemplates.keys()].filter((id) => !aTemplates.has(id))
  const plan = [
    ...pick([...aTemplates.keys()], Number(opt('--a', 30))).map((id) => [
      'A',
      id,
      aTemplates.get(id),
    ]),
    ...pick(
      bOnly.length >= Number(opt('--b', 10)) ? bOnly : [...bTemplates.keys()],
      Number(opt('--b', 10)),
    ).map((id) => ['B', id, bTemplates.get(id)]),
  ]
  const pairs = { A: [], B: [] }
  await withRenderPage(
    async (page) => {
      // a second page of the same browser composes the images
      const sheet = await page.context().browser().newPage()
      for (const [cls, id, pagesMap] of plan) {
        const t = readTemplate(id)
        const best = [...pagesMap.entries()].sort((a, b) => b[1].length - a[1].length)[0]
        const [pageNo, chosen] = best
        // rescan for the geometry (the report only keeps what a person reads)
        const { labels } = scanTemplate(t)
        const wanted = new Set(chosen.map((r) => r.id))
        const mine = labels.filter((l) => l.page === pageNo - 1 && wanted.has(l.id))
        const after = applyProposals(t, mine)
        const shots = []
        for (const version of [t, after]) {
          const inlined = inlineAssetsForRender(version)
          await page.setViewportSize(viewportOf(inlined, pageNo - 1))
          await page.evaluate(([tpl, i]) => window.__renderPage(tpl, i), [inlined, pageNo - 1])
          const h = viewportOf(inlined, pageNo - 1).height
          const w = Math.ceil(inlined.width)
          // a tall page (a website, an infographic): only the band with the changed labels
          let clip
          if (h > 1.5 * w) {
            const top = Math.min(...mine.map((l) => l.grown.y)) - 120
            const bottom = Math.max(...mine.map((l) => l.grown.y + l.grown.h)) + 120
            const win = Math.round(Math.min(1.6 * w, Math.max(0.7 * w, bottom - top)))
            const y = Math.max(0, Math.min(h - win, Math.round((top + bottom) / 2 - win / 2)))
            clip = { x: 0, y, width: w, height: win }
          }
          const box = await page.locator('#artboard-page').boundingBox()
          const png = await page.screenshot({
            type: 'png',
            fullPage: true,
            clip: clip
              ? { ...clip, x: (box?.x ?? 0) + clip.x, y: (box?.y ?? 0) + clip.y }
              : { x: box?.x ?? 0, y: box?.y ?? 0, width: w, height: h },
          })
          shots.push(png.toString('base64'))
        }
        const file = `${cls}-${id}-p${pageNo}.webp`
        const webp = await sheet.evaluate(
          async ({ shots, title }) => {
            const load = (b64) =>
              new Promise((res) => {
                const img = new Image()
                img.onload = () => res(img)
                img.src = `data:image/png;base64,${b64}`
              })
            const [b, a] = await Promise.all(shots.map(load))
            const k = Math.min(1, 1100 / b.width)
            const w = Math.round(b.width * k)
            const h = Math.round(b.height * k)
            const bar = 34
            const c = document.createElement('canvas')
            c.width = w * 2 + 12
            c.height = h + bar
            const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
            x.fillStyle = '#ffffff'
            x.fillRect(0, 0, c.width, c.height)
            x.fillStyle = '#111111'
            x.font = '600 20px sans-serif'
            x.fillText(`before   ${title}`, 6, 24)
            x.fillText('after', w + 18, 24)
            x.drawImage(b, 0, bar, w, h)
            x.drawImage(a, w + 12, bar, w, h)
            x.strokeStyle = '#999999'
            x.strokeRect(0.5, bar + 0.5, w - 1, h - 1)
            x.strokeRect(w + 12.5, bar + 0.5, w - 1, h - 1)
            return c.toDataURL('image/webp', 0.88).split(',')[1]
          },
          {
            shots,
            title: `${id} p${pageNo} (${mine.length} label${mine.length === 1 ? '' : 's'})`,
          },
        )
        writeFileSync(join(out, file), Buffer.from(webp, 'base64'))
        pairs[cls].push({ file, id, page: pageNo, labels: mine.length })
        console.log(`  ${join(out, file)}`)
      }
      // a contact sheet per class: the pairs in rows of three
      for (const cls of ['A', 'B']) {
        const imgs = pairs[cls].map((p) => readFileSync(join(out, p.file)).toString('base64'))
        if (!imgs.length) continue
        const webp = await sheet.evaluate(async (imgs) => {
          const load = (b64) =>
            new Promise((res) => {
              const img = new Image()
              img.onload = () => res(img)
              img.src = `data:image/webp;base64,${b64}`
            })
          const all = await Promise.all(imgs.map(load))
          const cols = 2
          const cell = 1300
          const rowsH = []
          all.forEach((im, i) => {
            const r = Math.floor(i / cols)
            rowsH[r] = Math.max(rowsH[r] ?? 0, Math.round((im.height * cell) / im.width))
          })
          const c = document.createElement('canvas')
          c.width = cols * cell + (cols + 1) * 10
          c.height = rowsH.reduce((s, h) => s + h + 10, 10)
          const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
          x.fillStyle = '#d8d8d8'
          x.fillRect(0, 0, c.width, c.height)
          let y = 10
          for (let r = 0; r < rowsH.length; r++) {
            for (let k = 0; k < cols; k++) {
              const im = all[r * cols + k]
              if (!im) continue
              x.drawImage(
                im,
                10 + k * (cell + 10),
                y,
                cell,
                Math.round((im.height * cell) / im.width),
              )
            }
            y += rowsH[r] + 10
          }
          return c.toDataURL('image/webp', 0.85).split(',')[1]
        }, imgs)
        const file = `contact-${cls}.webp`
        writeFileSync(join(out, file), Buffer.from(webp, 'base64'))
        console.log(`  ${join(out, file)}`)
      }
      await sheet.close()
    },
    { deviceScaleFactor: 1 },
  )
  writeFileSync(join(out, 'render-index.json'), JSON.stringify(pairs, null, 1))
}

await (command === 'scan' ? scan() : render())
