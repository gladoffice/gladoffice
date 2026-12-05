#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Texts that break where they should not, as the artboard harness renders them (report
 * only; changes no template). The kinds and their rules: ../scripts/text-breaks-core.mjs
 * (a line break inside a number or a word, lines taller than their box or wider than a box
 * that does not wrap, ink that meets another text's ink).
 *
 *   node tools/text-breaks.mjs scan   --out DIR [--shard i/n] [--ids a,b] [--category c,d] [--limit N]
 *   node tools/text-breaks.mjs report --out DIR
 *   node tools/text-breaks.mjs render --out DIR [--n 20] [--seed N]
 *
 * scan:   every page of every template drawn at its own size with the hosted faces, headless;
 *         findings go to DIR/findings-<shard>.jsonl, what was looked at to DIR/stats-<shard>.json.
 *         Shards (`--shard 1/3`) split the templates, so several runs can share the work.
 *         Pages of films (video, mobile-video, social-story) are not checked for overlaps.
 * report: the shards together: report.json and report.csv (one row per finding), counts.json
 *         and counts.md (per category and kind: templates, pages and texts).
 * render: samples of each kind (`--n` in all), the page with the offending texts outlined,
 *         as WebP, and one contact sheet.
 */
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  viewportOf,
  withRenderPage,
} from './lib/browser.mjs'
import { FILMS } from './lib/ink-collisions.mjs'
import {
  bandOf,
  composeWebp,
  contactWebp,
  readTemplate,
  seeded,
  shootPage,
  templateIds,
} from './lib/sample-renders.mjs'

const [command, ...rest] = process.argv.slice(2)
const opt = (k, fallback) => {
  const i = rest.indexOf(k)
  return i >= 0 ? rest[i + 1] : fallback
}
const out = opt('--out')
if (!['scan', 'report', 'render'].includes(command) || !out) {
  console.error(
    'usage: node tools/text-breaks.mjs scan --out DIR [--shard i/n] [--ids a,b] [--category c,d] [--limit N]\n' +
      '       node tools/text-breaks.mjs report --out DIR\n' +
      '       node tools/text-breaks.mjs render --out DIR [--n 20] [--seed N]',
  )
  process.exit(2)
}
mkdirSync(out, { recursive: true })

const KINDS = ['breaks-number', 'breaks-word', 'overflows-box', 'overlaps-text', 'grows-box']
/** the kinds that show a fault on the page; the samples are drawn from these */
const VISIBLE = KINDS.filter((k) => k !== 'grows-box')
const CORE = join(TEMPLATES_ROOT, 'scripts', 'text-breaks-core.mjs')

/**
 * Run in the page after a page is drawn: each text's facts, judged by the core module
 * (imported into the page), and only the findings come back.
 * @param {{ core: string, autoIds: string[], overlaps: boolean }} arg
 */
async function findInPage({ core, autoIds, overlaps }) {
  const { boxProblems, overlapProblems } = await import(core)
  const root = /** @type {HTMLElement} */ (document.getElementById('artboard-page'))
  const pageBox = root.getBoundingClientRect()
  const ink = window.__inkBoxes()
  const auto = new Set(autoIds)
  const range = document.createRange()
  // the distinct lines (by top) of a list of rectangles
  const lineTops = (/** @type {DOMRect[]} */ rects) => {
    const tops = /** @type {number[]} */ ([])
    for (const r of rects)
      if (r.width > 0 && r.height > 0 && !tops.some((t) => Math.abs(t - r.top) < 0.5 * r.height))
        tops.push(r.top)
    return tops.length
  }
  const found = []
  const texts = []
  const facts = new Map()
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (
    root.querySelectorAll('[data-el-type="text"]')
  )) {
    const id = /** @type {string} */ (node.dataset.elId)
    const inner = /** @type {HTMLElement | null} */ (node.firstElementChild)
    const text = node.textContent ?? ''
    if (!inner || !text.trim()) continue
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // opacity and turn of the text and everything it sits in
    let opacity = 1
    let turn = 0
    for (let n = /** @type {HTMLElement | null} */ (node); n && n !== root.parentElement;) {
      const cs = getComputedStyle(n)
      opacity *= Number(cs.opacity)
      if (cs.transform !== 'none') {
        const m = new DOMMatrix(cs.transform)
        turn += (Math.atan2(m.b, m.a) * 180) / Math.PI
      }
      n = n.parentElement
    }
    // the line breaks inside an unspaced run of characters
    const breaks = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    for (
      let t = /** @type {Text | null} */ (walker.nextNode());
      t;
      t = /** @type {Text | null} */ (walker.nextNode())
    ) {
      if (t.data.length < 2) continue
      range.selectNodeContents(t)
      if (lineTops([...range.getClientRects()]) < 2) continue
      for (const m of t.data.matchAll(/\S+/g)) {
        const token = m[0]
        const start = /** @type {number} */ (m.index)
        if (token.length < 2) continue
        range.setStart(t, start)
        range.setEnd(t, start + token.length)
        if (lineTops([...range.getClientRects()]) < 2) continue
        let at = start
        let prev = null
        for (const ch of Array.from(token)) {
          range.setStart(t, at)
          range.setEnd(t, at + ch.length)
          const r = range.getBoundingClientRect()
          if (prev && r.height > 0 && r.top > prev.top + 0.5 * r.height)
            breaks.push({ before: prev.ch, after: ch, token })
          if (r.height > 0) prev = { ch, top: r.top }
          at += ch.length
        }
      }
    }
    const box = ink[id]?.box ?? [0, 0, 0, 0]
    facts.set(id, { text, box })
    for (const p of boxProblems({
      breaks,
      contentH: inner.scrollHeight,
      boxH: node.clientHeight,
      scrollW: inner.scrollWidth,
      clientW: node.clientWidth,
      auto: auto.has(id),
      wraps: !/^(pre|nowrap)$/.test(getComputedStyle(inner).whiteSpace),
    }))
      found.push({ id, ...p })
    texts.push({ id, text, opacity, turn, lines: ink[id]?.lines ?? [] })
  }
  if (overlaps) found.push(...overlapProblems(texts))
  return {
    texts: texts.length,
    found: found.map((p) => ({
      ...p,
      text: (facts.get(p.id)?.text ?? '').slice(0, 80),
      box: (facts.get(p.id)?.box ?? []).map(Math.round),
    })),
    page: [pageBox.width, pageBox.height],
  }
}

/** the ids of the texts whose box grows with their text (the harness's own rule) */
function autoHeightIds(elements, ids = []) {
  for (const el of elements) {
    if (el.type === 'text' && el.autoHeight !== false) ids.push(el.id)
    if (el.type === 'group') autoHeightIds(el.children, ids)
  }
  return ids
}

async function scan() {
  const [index, total] = (opt('--shard', '1/1') ?? '1/1').split('/').map(Number)
  const only = opt('--ids')?.split(',')
  const cats = opt('--category')?.split(',')
  const limit = Number(opt('--limit', 0))
  const shard = `${index}-of-${total}`
  const file = join(out, `findings-${shard}.jsonl`)
  writeFileSync(file, '')
  // the pages that did not draw at all (a template that breaks the renderer)
  const errors = join(out, `errors-${shard}.jsonl`)
  writeFileSync(errors, '')
  const ids = (only ?? templateIds()).filter((_, i) => i % total === index - 1)
  const stats = { templates: 0, pages: 0, texts: 0, errors: 0, ms: 0 }
  const started = Date.now()
  await withRenderPage(
    async (page) => {
      let size = ''
      let failed = 0
      for (const id of ids) {
        const t = readTemplate(id)
        if (cats && !cats.includes(t.category)) continue
        if (limit && stats.templates >= limit) break
        stats.templates++
        for (let i = 0; i < t.pages.length; i++) {
          try {
            const vp = viewportOf(t, i)
            if (`${vp.width}x${vp.height}` !== size) {
              size = `${vp.width}x${vp.height}`
              await page.setViewportSize(vp)
            }
            await page.evaluate(([tpl, n]) => window.__renderPage(tpl, n), [t, i])
            const got = await page.evaluate(findInPage, {
              core: `/@fs${CORE}`,
              autoIds: autoHeightIds(t.pages[i].elements),
              // a film's pages play: texts of one spot appear one after the other, so their
              // paused page puts them on top of each other by design
              overlaps: !FILMS.includes(t.category),
            })
            stats.pages++
            stats.texts += got.texts
            failed = 0
            if (got.found.length)
              appendFileSync(
                file,
                got.found
                  .map((f) =>
                    JSON.stringify({ template: id, category: t.category, page: i + 1, ...f }),
                  )
                  .join('\n') + '\n',
              )
          } catch (e) {
            stats.errors++
            const error = String(e).split('\n')[0]
            console.error(`\n  ${id} p${i + 1}: ${error}`)
            appendFileSync(
              errors,
              JSON.stringify({ template: id, category: t.category, page: i + 1, error }) + '\n',
            )
            failed += 1
            if (failed > 25) throw new Error('25 pages in a row failed; stopping', { cause: e })
          }
        }
        if (stats.templates % 50 === 0)
          process.stderr.write(
            `\r  ${shard}: ${stats.templates} / ${ids.length} templates, ${stats.pages} pages, ${Math.round((Date.now() - started) / 1000)} s`,
          )
      }
    },
    { deviceScaleFactor: 1 },
  )
  stats.ms = Date.now() - started
  writeFileSync(join(out, `stats-${shard}.json`), JSON.stringify(stats))
  console.error(`\n${shard}: ${JSON.stringify(stats)}`)
}

/** the findings of every shard in one list, and the stats summed */
function readShards() {
  const rows = []
  const errors = []
  const stats = { templates: 0, pages: 0, texts: 0, errors: 0 }
  for (const f of readdirSync(out)) {
    if (/^findings-.*\.jsonl$/.test(f))
      for (const line of readFileSync(join(out, f), 'utf8').split('\n'))
        if (line) rows.push(JSON.parse(line))
    if (/^errors-.*\.jsonl$/.test(f))
      for (const line of readFileSync(join(out, f), 'utf8').split('\n'))
        if (line) errors.push(JSON.parse(line))
    if (/^stats-.*\.json$/.test(f))
      for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(out, f), 'utf8'))))
        if (k in stats) stats[k] += v
  }
  return { rows, errors, stats }
}

function report() {
  const { rows, errors, stats } = readShards()
  rows.sort(
    (a, b) =>
      a.template.localeCompare(b.template) || a.page - b.page || a.kind.localeCompare(b.kind),
  )
  writeFileSync(join(out, 'report.json'), JSON.stringify(rows, null, 1))
  writeFileSync(join(out, 'render-errors.json'), JSON.stringify(errors, null, 1))
  const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
  const header = ['kind', 'template', 'category', 'page', 'id', 'text', 'detail', 'with']
  writeFileSync(
    join(out, 'report.csv'),
    [header.join(','), ...rows.map((r) => header.map((h) => csv(r[h] ?? '')).join(','))].join(
      '\n',
    ) + '\n',
  )
  // per category and kind: templates, pages and texts with the problem
  const tally = (list) => {
    const o = {}
    for (const k of KINDS) {
      const of = list.filter((r) => r.kind === k)
      o[k] = {
        templates: new Set(of.map((r) => r.template)).size,
        pages: new Set(of.map((r) => `${r.template}#${r.page}`)).size,
        texts: new Set(of.map((r) => `${r.template}#${r.page}#${r.id}`)).size,
      }
    }
    const any = (f) => new Set(list.map(f)).size
    o.any = {
      templates: any((r) => r.template),
      pages: any((r) => `${r.template}#${r.page}`),
      texts: any((r) => `${r.template}#${r.page}#${r.id}`),
    }
    return o
  }
  const categories = [...new Set(rows.map((r) => r.category))].sort()
  const summary = {
    looked: stats,
    all: tally(rows),
    withoutWeb: tally(rows.filter((r) => !['website', 'mobile-app'].includes(r.category))),
    categories: Object.fromEntries(
      categories.map((c) => [c, tally(rows.filter((r) => r.category === c))]),
    ),
  }
  writeFileSync(join(out, 'counts.json'), JSON.stringify(summary, null, 1))
  const cell = (v) => `${v.templates} / ${v.pages} / ${v.texts}`
  const md = [
    `${stats.templates} templates, ${stats.pages} pages and ${stats.texts} texts looked at; ${stats.errors} pages did not draw at all (render-errors.json: ${[...new Set(errors.map((e) => e.template))].length} templates).`,
    'Each cell: templates / pages / texts.',
    '',
    `| category | ${KINDS.join(' | ')} | any |`,
    `|---|${KINDS.map(() => '---:').join('|')}|---:|`,
    ...categories.map(
      (c) =>
        `| ${c} | ${[...KINDS, 'any'].map((k) => cell(summary.categories[c][k])).join(' | ')} |`,
    ),
    `| **all** | ${[...KINDS, 'any'].map((k) => cell(summary.all[k])).join(' | ')} |`,
    `| **all without website and mobile-app** | ${[...KINDS, 'any'].map((k) => cell(summary.withoutWeb[k])).join(' | ')} |`,
  ]
  writeFileSync(join(out, 'counts.md'), `${md.join('\n')}\n`)
  console.log(md.join('\n'))
}

/** the outlines on the page: the text red, what it meets orange (in page px) */
async function outline(page, items) {
  await page.evaluate((items) => {
    const root = /** @type {HTMLElement} */ (document.getElementById('artboard-page'))
    const at = root.getBoundingClientRect()
    for (const [id, color] of items) {
      const node = root.querySelector(`[data-el-id="${id}"]`)
      if (!node) continue
      const r = node.getBoundingClientRect()
      const d = document.createElement('div')
      d.style.cssText = `position:absolute;left:${r.left - at.left - 3}px;top:${r.top - at.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:3px solid ${color};box-sizing:border-box;pointer-events:none;z-index:2147483000`
      root.append(d)
    }
  }, items)
}

async function render() {
  const rows = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
  const { pick } = seeded(opt('--seed', '1'))
  const n = Number(opt('--n', 20))
  // an even share of each kind, one page of a template once, the rest from what is left
  const byKind = Object.fromEntries(
    KINDS.map((k) => [
      k,
      pick(
        rows.filter((r) => r.kind === k),
        1e9,
      ),
    ]),
  )
  const taken = []
  const used = new Set()
  const take = (list, want) => {
    for (const r of list) {
      if (want <= 0) break
      if (used.has(r.template)) continue
      used.add(r.template)
      taken.push(r)
      want--
    }
  }
  const per = Math.ceil(n / VISIBLE.length)
  for (const k of VISIBLE) take(byKind[k], per)
  take(
    pick(
      rows.filter((r) => VISIBLE.includes(r.kind)),
      1e9,
    ),
    n - taken.length,
  )
  const samples = taken.slice(0, n)
  const shots = []
  await withRenderPage(
    async (page) => {
      const sheet = await page.context().browser().newPage()
      for (const [i, r] of samples.entries()) {
        const t = readTemplate(r.template)
        const inlined = inlineAssetsForRender(t)
        const { width, height } = viewportOf(inlined, r.page - 1)
        await page.setViewportSize({ width, height })
        await page.evaluate(([tpl, k]) => window.__renderPage(tpl, k), [inlined, r.page - 1])
        await outline(page, [[r.id, '#ff1744'], ...(r.with ? [[r.with, '#ff9100']] : [])])
        const [, y, , h] = r.box
        const band = bandOf(width, height, y, y + h)
        const png = await shootPage(page, width, height, band)
        const title = `${r.kind}   ${r.template} p${r.page}   ${r.detail}`.slice(0, 100)
        const webp = await composeWebp(sheet, [png], [title])
        const file = `${String(i + 1).padStart(2, '0')}-${r.kind}-${r.template}-p${r.page}.webp`
        writeFileSync(join(out, file), Buffer.from(webp, 'base64'))
        shots.push({ file, ...r })
        console.log(`  ${join(out, file)}`)
      }
      const imgs = shots.map((s) => readFileSync(join(out, s.file)).toString('base64'))
      if (imgs.length) {
        const webp = await contactWebp(sheet, imgs, 2, 1000)
        writeFileSync(join(out, 'contact-overflow.webp'), Buffer.from(webp, 'base64'))
        console.log(`  ${join(out, 'contact-overflow.webp')}`)
      }
      await sheet.close()
    },
    { deviceScaleFactor: 1 },
  )
  writeFileSync(join(out, 'render-index.json'), JSON.stringify(shots, null, 1))
}

if (command === 'scan') await scan()
else if (command === 'report') report()
else await render()
