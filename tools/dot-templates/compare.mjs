#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Contact sheets of Dot's template deliveries (packages/templates/IMPORT.md, Package T,
 * Contact sheets): for a T2 redo the old version beside the new one, each as its first page
 * large and a strip of every page; for a T1 template the new one alone. Rendered with the
 * editor's renderer (packages/templates/tools/delivery/sheets.mjs), three templates a sheet.
 *
 *   node tools/dot-templates/compare.mjs <out dir> <old dir|-> <new dir> [ids…]
 *
 * `<old dir>` and `<new dir>` hold `<id>.json` files (`-`: no old versions); the pictures
 * come from the catalogue's assets. Writes `<out dir>/sheets/sheet-NN.jpg` and the page
 * renders under `<out dir>/sheets/render/`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  esc,
  renderEvidence,
  writeSheets,
} from '../../packages/templates/tools/delivery/sheets.mjs'

/** templates a sheet, and the most pages a strip shows */
export const PER_SHEET = 3
export const STRIP_PAGES = 8
export const SIZE = { width: 1920, height: 1860 }

/**
 * The renders and sheet cells for `rows` (`{ id, label, columns: [{ title, template }] }`):
 * one render entry per column (`render/<column>/<id>/p<N>.jpg`) and one cell per row.
 */
export function plan(rows) {
  const renders = []
  const cells = rows.map((r, i) => {
    const columns = r.columns.map((c) => {
      const pages = Math.min(c.template.pages.length, STRIP_PAGES)
      const files = Array.from(
        { length: pages },
        (_, k) => `render/${c.title}/${r.id}/p${k + 1}.jpg`,
      )
      renders.push({ id: `${c.title}/${r.id}`, renders: files, template: c.template })
      return { title: c.title, pages: c.template.pages.length, files }
    })
    return {
      id: r.id,
      label: r.label ?? '',
      columns,
      renders: columns.flatMap((c) => c.files),
      sheet: `sheet-${String(Math.floor(i / PER_SHEET) + 1).padStart(2, '0')}.jpg`,
      cell: (i % PER_SHEET) + 1,
    }
  })
  return { renders, cells }
}

/** The HTML of one sheet: a band per template, its versions side by side. */
export function compareHtml(cells, dir) {
  const url = (rel) => pathToFileURL(join(dir, rel)).href
  const column = (c) =>
    `<div class="col"><div class="tag">${esc(c.title.toUpperCase())} <i>${c.pages} page(s)</i></div>` +
    `<div class="first"><img src="${url(c.files[0])}"></div>` +
    `<div class="strip">${c.files.map((f) => `<img src="${url(f)}">`).join('')}</div></div>`
  const band = (e) =>
    `<div class="band"><div class="label"><b>#${e.cell}</b> ${esc(e.id)} <span>${esc(e.label)}</span></div>` +
    `<div class="cols">${e.columns.map(column).join('')}</div></div>`
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#fff;font:15px/1.25 sans-serif;color:#111}
.sheet{width:${SIZE.width}px;height:${SIZE.height}px;box-sizing:border-box;padding:6px;display:grid;grid-template-rows:repeat(${PER_SHEET},1fr);gap:6px}
.band{display:flex;flex-direction:column;border:2px solid #333;min-height:0}
.label{background:#111;color:#fff;padding:4px 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.label b{color:#ffd84a;font-size:18px}.label span{color:#9fe0a8;margin-left:12px}
.cols{flex:1;display:flex;gap:6px;padding:4px;min-height:0;background:#cfcfcf}
.col{flex:1;display:flex;flex-direction:column;min-width:0;background:#e6e6e6}
.tag{font-weight:bold;padding:2px 6px}.tag i{font-weight:normal;color:#555}
.first{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.strip{height:110px;display:flex;gap:4px;padding:4px;justify-content:center}
.strip img{height:100%;width:auto;max-width:${Math.floor(SIZE.width / 2 / STRIP_PAGES) - 8}px;object-fit:contain}
img{max-width:100%;max-height:100%;object-fit:contain;display:block}
</style><div class="sheet">${cells.map(band).join('')}</div>`
}

/** Renders `rows` and writes their sheets into `<dir>/sheets`; returns the cells. */
export async function writeComparison(dir, rows) {
  const out = join(dir, 'sheets')
  const { renders, cells } = plan(rows)
  await renderEvidence(out, renders, { load: (e) => e.template })
  await writeSheets(out, cells, { html: compareHtml, size: SIZE })
  return cells.map((c) => ({ ...c, rendered: c.renders.every((r) => existsSync(join(out, r))) }))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [outDir, oldDir, newDir, ...only] = process.argv.slice(2)
  if (!outDir || !oldDir || !newDir) {
    console.error(
      'usage: node tools/dot-templates/compare.mjs <out dir> <old dir|-> <new dir> [ids…]',
    )
    process.exit(2)
  }
  const read = (d, id) => JSON.parse(readFileSync(join(d, `${id}.json`), 'utf8'))
  const ids = only.length
    ? only
    : readdirSync(newDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .sort()
  const rows = ids.map((id) => ({
    id,
    columns: [
      ...(oldDir !== '-' && existsSync(join(oldDir, `${id}.json`))
        ? [{ title: 'old', template: read(oldDir, id) }]
        : []),
      { title: 'new', template: read(newDir, id) },
    ],
  }))
  const cells = await writeComparison(resolve(outDir), rows)
  for (const c of cells)
    console.log(`${c.sheet} #${c.cell} ${c.id}${c.rendered ? '' : ' NOT rendered'}`)
}
