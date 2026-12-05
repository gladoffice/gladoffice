#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Scan the templates for small labels beside a large value and report them; changes no
 * template (rules and classes: ../scripts/label-sizes-core.mjs, TASTE.md, Type, Minimum sizes).
 * Labels are decided as sets: every text of one style on a page that plays the label role
 * grows to one size, or none does.
 *
 *   node tools/label-sizes.mjs scan   --out DIR [--ids a,b] [--category c,d] [--limit N] [--seed N]
 *   node tools/label-sizes.mjs render --out DIR [--a 30] [--b 10] [--seed N]
 *
 * scan:   report.json and report.csv (one row per label of every class A and B set),
 *         counts.json and counts.md (per category: templates, sets and labels; websites and
 *         mobile apps apart, leaving the totals), c-sample.json (why small texts were left
 *         alone, 20 random ones, 20 with no value beside them). Text widths are measured in the
 *         artboard harness with the hosted faces (the editor's own measurer), headless.
 * render: before/after pairs of random class A and B pages with the set sizes applied in
 *         memory (never saved), as side-by-side WebP, and a contact sheet per class.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  viewportOf,
  withRenderPage,
} from './lib/browser.mjs'
import {
  bandOf,
  composeWebp,
  contactWebp,
  readTemplate,
  seeded,
  shootPage,
  templateIds,
} from './lib/sample-renders.mjs'
import {
  applyProposals,
  finishSet,
  measureSpec,
  scanTemplate,
  withSize,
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

/** web text scale: counted apart and never rendered (a separate decision) */
const APART = new Set(['website', 'mobile-app'])

const { pick } = seeded(opt('--seed', '1'))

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
  const ids = only ?? templateIds()
  const limit = Number(opt('--limit', 0))
  const sets = []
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
    for (const s of r.sets) sets.push({ template: id, category: t.category, ...s })
    for (const s of r.small) smalls.push({ template: id, category: t.category, ...s })
    categories[t.category].small +=
      r.small.length + r.sets.reduce((n, s) => n + s.members.length, 0)
  }
  const members = sets.reduce((n, s) => n + s.members.length, 0)
  console.error(
    `scanned ${scanned} templates: ${sets.length} label sets (${members} labels), ${smalls.length} other small texts`,
  )

  const specs = new Map()
  for (const s of sets)
    for (const m of s.members) {
      const key = JSON.stringify(measureSpec(m))
      if (!specs.has(key)) specs.set(key, JSON.parse(key))
    }
  const widths = specs.size ? await measureWidths(specs) : new Map()
  const done = sets.map((s) => {
    const f = finishSet(s, (spec) => widths.get(JSON.stringify(spec)))
    return { template: s.template, category: s.category, ...f }
  })

  // one row per label
  const rows = done.flatMap((s) =>
    s.members.map((m) => ({
      class: s.class,
      setId: `${s.template}#p${s.page + 1}#${s.family}-${s.size}-${s.weight}-${s.color}`,
      template: s.template,
      category: s.category,
      apart: APART.has(s.category),
      page: s.page + 1,
      index: m.path.join('.'),
      id: m.id,
      text: m.text,
      size: m.size,
      font: s.family,
      setLabels: s.members.length,
      setPaired: s.paired,
      value: m.partner?.text ?? '',
      valueSize: m.partner?.size ?? '',
      pairing: m.partner?.kind ?? '',
      proposed: s.proposed,
      // the one size the whole set takes (A); what a render draws for a B set
      newSize: s.size ?? '',
      shown: s.shown,
      boxW: Math.round(m.boxW),
      textW: Math.round(m.textWidth),
      reasons: s.reasons.join('; '),
    })),
  )
  writeFileSync(join(out, 'report.json'), JSON.stringify(rows, null, 1))
  const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
  const header = Object.keys(rows[0] ?? { class: 0 })
  writeFileSync(
    join(out, 'report.csv'),
    [header.join(','), ...rows.map((r) => header.map((h) => csv(r[h])).join(','))].join('\n') +
      '\n',
  )

  // counts per category: templates, sets and labels of each class
  const tally = (list) => {
    const c = {
      A: { templates: new Set(), sets: new Set(), labels: 0 },
      B: { templates: new Set(), sets: new Set(), labels: 0 },
    }
    for (const r of list) {
      c[r.class].templates.add(r.template)
      c[r.class].sets.add(r.setId)
      c[r.class].labels++
    }
    const plain = (x) => ({ templates: x.templates.size, sets: x.sets.size, labels: x.labels })
    return { A: plain(c.A), B: plain(c.B) }
  }
  const names = Object.keys(categories).sort()
  const main = names.filter((c) => !APART.has(c))
  const line = (cat) => ({
    templates: categories[cat].templates,
    smallTexts: categories[cat].small,
    ...tally(rows.filter((r) => r.category === cat)),
  })
  const summary = {
    scanned,
    scannedWithoutWebApps: main.reduce((n, c) => n + categories[c].templates, 0),
    total: tally(rows.filter((r) => !r.apart)),
    categories: Object.fromEntries(main.map((c) => [c, line(c)])),
    apart: Object.fromEntries(names.filter((c) => APART.has(c)).map((c) => [c, line(c)])),
  }
  writeFileSync(join(out, 'counts.json'), JSON.stringify(summary, null, 1))
  const row = (k, c) =>
    `| ${k} | ${c.templates} | ${c.A.templates} | ${c.A.sets} | ${c.A.labels} | ${c.B.templates} | ${c.B.sets} | ${c.B.labels} |`
  const md = [
    '| category | templates | A templates | A sets | A labels | B templates | B sets | B labels |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...main.map((c) => row(c, summary.categories[c])),
    row('**all (without website and mobile-app)**', {
      templates: summary.scannedWithoutWebApps,
      A: summary.total.A,
      B: summary.total.B,
    }),
    '',
    'Apart (web text scale, a separate decision; not in the totals):',
    '',
    '| category | templates | A templates | A sets | A labels | B templates | B sets | B labels |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...Object.entries(summary.apart).map(([c, v]) => row(c, v)),
  ]
  writeFileSync(join(out, 'counts.md'), `${md.join('\n')}\n`)

  // why the small texts left alone were left alone, why B sets stay as they are, 20 at random
  const count = (list) => {
    const m = {}
    for (const x of list) m[x] = (m[x] ?? 0) + 1
    return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]))
  }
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
  const kept = smalls.filter((s) => !APART.has(s.category))
  const bSets = done.filter((s) => s.class === 'B' && !APART.has(s.category))
  writeFileSync(
    join(out, 'c-sample.json'),
    JSON.stringify(
      {
        reasons: count(kept.map((s) => s.why)),
        bReasons: count(bSets.flatMap((s) => s.reasons)),
        sample: pick(kept, 20).map(leftAlone),
        // the small texts with nothing like a value beside them, the nearest to a label
        sampleNoValue: pick(
          kept.filter((s) => s.why === 'no value beside it'),
          20,
        ).map(leftAlone),
      },
      null,
      1,
    ),
  )
  console.log(md.join('\n'))
}

/** by template, then page: the report's rows of one class (never the web ones) */
function byPage(rows, cls) {
  const byTemplate = new Map()
  for (const r of rows.filter((r) => r.class === cls && !r.apart)) {
    const m = byTemplate.get(r.template) ?? new Map()
    m.set(r.page, [...(m.get(r.page) ?? []), r])
    byTemplate.set(r.template, m)
  }
  return byTemplate
}

async function render() {
  const rows = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
  const aTemplates = byPage(rows, 'A')
  const bTemplates = byPage(rows, 'B')
  const nA = Number(opt('--a', 30))
  const nB = Number(opt('--b', 10))
  // class B pages are shown on templates with no A set
  const bOnly = [...bTemplates.keys()].filter((id) => !aTemplates.has(id))
  const plan = [
    ...pick([...aTemplates.keys()], nA).map((id) => ['A', id, aTemplates.get(id)]),
    ...pick(bOnly.length >= nB ? bOnly : [...bTemplates.keys()], nB).map((id) => [
      'B',
      id,
      bTemplates.get(id),
    ]),
  ]
  const pairs = { A: [], B: [] }
  await withRenderPage(
    async (page) => {
      // a second page of the same browser composes the images
      const sheet = await page.context().browser().newPage()
      for (const [cls, id, pagesMap] of plan) {
        const t = readTemplate(id)
        // the page with most labels of the class
        const [pageNo, chosen] = [...pagesMap.entries()].sort(
          (a, b) => b[1].length - a[1].length,
        )[0]
        // rescan for the geometry (the report only keeps what a person reads); the sizes the
        // report names (A: the set's size; B: what the set would need) are drawn
        const drawn = new Map(chosen.map((r) => [r.id, r.shown]))
        const mine = scanTemplate(t)
          .sets.filter((s) => s.page === pageNo - 1 && s.members.some((m) => drawn.has(m.id)))
          .map((s) => withSize(s, drawn.get(s.members.find((m) => drawn.has(m.id)).id)))
        const labels = mine.flatMap((s) => s.members)
        const after = applyProposals(t, mine)
        const shots = []
        for (const version of [t, after]) {
          const inlined = inlineAssetsForRender(version)
          const { width, height } = viewportOf(inlined, pageNo - 1)
          await page.setViewportSize({ width, height })
          await page.evaluate(([tpl, i]) => window.__renderPage(tpl, i), [inlined, pageNo - 1])
          // a tall page (a website, an infographic): only the band with the changed labels
          const band = bandOf(
            width,
            height,
            Math.min(...labels.map((m) => m.grown.y)),
            Math.max(...labels.map((m) => m.grown.y + m.grown.h)),
          )
          shots.push(await shootPage(page, width, height, band))
        }
        const file = `${cls}-${id}-p${pageNo}.webp`
        const title = `${id} p${pageNo} (${mine.length} set${mine.length === 1 ? '' : 's'}, ${labels.length} labels)`
        const webp = await composeWebp(sheet, shots, [`before   ${title}`, 'after'])
        writeFileSync(join(out, file), Buffer.from(webp, 'base64'))
        pairs[cls].push({ file, id, page: pageNo, sets: mine.length, labels: labels.length })
        console.log(`  ${join(out, file)}`)
      }
      // a contact sheet per class: the pairs in rows of two
      for (const cls of ['A', 'B']) {
        const imgs = pairs[cls].map((p) => readFileSync(join(out, p.file)).toString('base64'))
        if (!imgs.length) continue
        const webp = await contactWebp(sheet, imgs, 2, 1300)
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
