// SPDX-License-Identifier: MIT
// How the website templates convert to responsive flow (docs/spec/responsive-web.md, Plan):
// per template, the reading texts left in canvases and the canvases' share of the content.
// A page already in auto layout is measured as stored (its scaleContent groups and the
// reading texts in them); only an absolute page is converted.
// usage: bun tools/responsive-report.ts [--apps] [--json out.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { estimateTextHeight, responsiveLayout, type RNode } from '@gladoffice/artboard/layout/cut'
import { convertPage } from '@gladoffice/artboard/layout/convert'
import type { CanvasElement, Page } from '@gladoffice/artboard/types'

const DIR = process.env.TEMPLATES_DIR ?? join(import.meta.dir, '..', 'templates')
const RTL = /[\u0590-\u08ff]/

interface Row {
  id: string
  pages: number
  clean: boolean
  stuck: number
  canvases: number
  /** the largest canvas's width as a share of the page */
  widest: number
  /** auto layout (docs/spec/auto-layout.md, Converter): the largest desktop drift, page px */
  drift: number
  /** a page the converter failed on */
  failed?: string
}

function canvases(n: RNode | null, out: RNode[] = []): RNode[] {
  if (!n) return out
  if (n.kind === 'canvas') out.push(n)
  if (n.kind === 'rows' || n.kind === 'cols') n.children.forEach((c) => canvases(c, out))
  if (n.kind === 'box' || n.kind === 'group') canvases(n.inner, out)
  return out
}

/** the texts a reader reads (layout/cut.ts, READING) */
const READING = new Set([
  'title',
  'heading',
  'subtitle',
  'body',
  'list',
  'quote',
  'cta',
  'nav',
  'eyebrow',
  'stat',
  'caption',
  'price',
  'contact',
])

/** a stored auto-layout page: its outermost scaleContent groups and the reading texts in them */
function storedArt(
  els: CanvasElement[],
  art: CanvasElement[] = [],
  stuck: string[] = [],
  inArt = false,
) {
  for (const e of els) {
    if (e.type === 'group') {
      if (e.scaleContent && !inArt) art.push(e)
      storedArt(e.children, art, stuck, inArt || !!e.scaleContent)
    } else if (
      inArt &&
      e.type === 'text' &&
      !e.hidden &&
      (!e.role || READING.has(e.role)) &&
      e.text.trim()
    )
      stuck.push(e.id)
  }
  return { art, stuck }
}

const rows: Row[] = []
/** pages already in auto layout, measured as stored */
let stored = 0
const APPS = process.argv.includes('--apps')
const prefix = APPS ? 'mobile-app-' : 'website-'
for (const f of readdirSync(DIR).filter((f) => f.startsWith(prefix) && f.endsWith('.json'))) {
  const t = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const rtl = t.lang
    ? ['ar', 'he', 'fa', 'ur'].includes(t.lang)
    : RTL.test(JSON.stringify(t.pages).slice(0, 20000))
  let stuck = 0
  let count = 0
  let widest = 0
  let drift = 0
  let failed: string | undefined
  for (const p of t.pages as Page[]) {
    if (p.autoLayout) {
      const { art, stuck: ids } = storedArt(p.elements)
      stuck += ids.length
      count += art.length
      for (const a of art) widest = Math.max(widest, a.width / t.width)
      // the stored desktop is the layout engine's result (Template validator, layout-geometry)
      stored++
      continue
    }
    try {
      const c = convertPage(
        { ...p, height: p.height ?? t.height },
        t.width,
        (el, w, size) => estimateTextHeight(el, w, size),
        { rtl, ...(APPS ? { kind: 'app' as const } : {}) },
      )
      drift = Math.max(drift, c.drift)
    } catch (e) {
      failed = `${p.id}: ${(e as Error).message}`
    }
    const r = responsiveLayout(
      { ...p, height: p.height ?? t.height },
      t.width,
      p.height ?? t.height,
      { rtl },
    )
    stuck += r.stuck.length
    for (const s of r.sections)
      for (const c of canvases(s.content)) {
        count++
        widest = Math.max(widest, c.box.w / t.width)
      }
  }
  rows.push({
    id: t.id,
    pages: t.pages.length,
    clean: stuck === 0,
    stuck,
    canvases: count,
    widest,
    drift,
    ...(failed ? { failed } : {}),
  })
}

const n = rows.length
const clean = rows.filter((r) => r.clean).length
const few = rows.filter((r) => !r.clean && r.stuck <= 3).length
const pct = (k: number) => `${((k / n) * 100).toFixed(1)} %`
console.log(`${APPS ? 'app' : 'website'} templates: ${n}`)
console.log(`clean (no reading text in a canvas): ${clean} (${pct(clean)})`)
console.log(`1–3 texts in canvases (a small hand pass): ${few} (${pct(few)})`)
console.log(`more (a real hand pass): ${n - clean - few} (${pct(n - clean - few)})`)
console.log(
  `templates with a canvas wider than half the page: ${rows.filter((r) => r.widest > 0.5).length}`,
)
const hist = [0, 1, 2, 3, 5, 10, 20, Infinity]
for (let i = 0; i < hist.length - 1; i++) {
  const k = rows.filter((r) => r.stuck >= hist[i]! && r.stuck < hist[i + 1]!).length
  console.log(`  stuck ${hist[i]}–${hist[i + 1] === Infinity ? '∞' : hist[i + 1]! - 1}: ${k}`)
}
// auto layout: clean, and the converted desktop within a few px of the design
const exact = (d: number) => rows.filter((r) => r.clean && !r.failed && r.drift <= d).length
console.log(
  `auto layout, clean and desktop within 4 px: ${exact(4)} (${pct(exact(4))}); within 16 px: ${exact(16)} (${pct(exact(16))})`,
)
console.log(`pages already in auto layout (measured as stored): ${stored}`)
console.log(`converter failures: ${rows.filter((r) => r.failed).length}`)
const out = process.argv.indexOf('--json')
if (out > 0) writeFileSync(process.argv[out + 1]!, JSON.stringify(rows, null, 1))
