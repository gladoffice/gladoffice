#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Renders and contact sheets for the styles-looks job (IMPORT.md, Model work): each
 * template's sampled pages rendered small with the editor's renderer, then contact sheets of
 * six templates each, numbered and labelled with their ids, that the model looks at.
 *
 *   node tools/delivery/sheets.mjs <shard dir…>
 *
 * Reads each shard's evidence.json (`renders`, `sheet`, `cell`) and writes the files it names.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  withBrowser,
  withRenderPage,
} from '../lib/browser.mjs'
import { SHEET } from './jobs-core.mjs'

const SCALE = 0.5
/** a long web page is cut to this many widths, from the top */
const MAX_ASPECT = 1.8

/**
 * render every page `evidence[].renders` names (render/<id>/p<N>.jpg) into `dir`; `load(e)`
 * gives the template of an entry (default: the catalogue's file of `e.id`)
 * @param {string} dir
 * @param {any[]} evidence
 * @param {{ load?: (e: any) => any }} [options]
 */
export async function renderEvidence(dir, evidence, { load } = {}) {
  const todo = evidence.filter((e) => e.renders.some((r) => !existsSync(join(dir, r))))
  if (!todo.length) return
  await withRenderPage(
    async (page) => {
      for (const e of todo) {
        let t
        try {
          t = inlineAssetsForRender(
            load
              ? load(e)
              : JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${e.id}.json`), 'utf8')),
          )
        } catch (err) {
          console.error(`${e.id}: ${/** @type {Error} */ (err).message}`)
          continue
        }
        for (const rel of e.renders) {
          const n = Number(/** @type {RegExpExecArray} */ (/p(\d+)\.jpg$/.exec(rel))[1])
          const height = t.pages[n - 1].height ?? t.height
          await page.setViewportSize({ width: t.width, height })
          try {
            await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx, {}), [t, n - 1])
            const box = await page.locator('#artboard-page').boundingBox()
            const file = join(dir, rel)
            mkdirSync(dirname(file), { recursive: true })
            await page.screenshot({
              path: file,
              type: 'jpeg',
              quality: 82,
              clip: {
                x: box.x,
                y: box.y,
                width: box.width,
                height: Math.min(box.height, box.width * MAX_ASPECT),
              },
            })
          } catch (err) {
            console.error(`${e.id} p${n}: ${/** @type {Error} */ (err).message}`)
          }
        }
      }
    },
    { deviceScaleFactor: SCALE },
  )
}

export const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )

/** the HTML of one contact sheet: SHEET.cols × SHEET.rows cells, number and id over each */
export function sheetHtml(cells, dir) {
  const url = (rel) => pathToFileURL(join(dir, rel)).href
  const cell = (e) => {
    const [first, ...more] = e.renders
    const side = more.length
      ? `<div class="more">${more.map((r) => `<img src="${url(r)}">`).join('')}</div>`
      : ''
    return `<div class="cell"><div class="label"><b>#${e.cell}</b> ${esc(e.id)}${
      e.pages > 1 ? ` <i>(${e.pages} pages)</i>` : ''
    }</div><div class="body"><div class="main"><img src="${url(first)}"></div>${side}</div></div>`
  }
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#fff;font:15px/1.2 sans-serif;color:#111}
.grid{display:grid;grid-template-columns:repeat(${SHEET.cols},1fr);grid-template-rows:repeat(${SHEET.rows},1fr);
width:${SHEET.width}px;height:${SHEET.height}px;gap:6px;box-sizing:border-box;padding:6px}
.cell{display:flex;flex-direction:column;border:2px solid #333;min-height:0;overflow:hidden}
.label{background:#111;color:#fff;padding:4px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.label b{font-size:20px;color:#ffd84a}.label i{color:#bbb}
.body{flex:1;display:flex;gap:4px;padding:4px;min-height:0;background:#cfcfcf}
.main{flex:2;min-width:0;display:flex;align-items:center;justify-content:center}
.more{flex:1;display:flex;flex-direction:column;gap:4px;min-width:0}
.more img{flex:1;min-height:0}
img{max-width:100%;max-height:100%;object-fit:contain;display:block;margin:auto}
.main img{width:100%;height:100%}
</style><div class="grid">${cells.map(cell).join('')}</div>`
}

/**
 * write every contact sheet `evidence[].sheet` names into `dir`; `html(cells, dir)` lays a
 * sheet out (default: sheetHtml) at `size` (default: SHEET)
 * @param {string} dir
 * @param {any[]} evidence
 * @param {{ html?: (cells: any[], dir: string) => string, size?: { width: number, height: number } }} [options]
 */
export async function writeSheets(dir, evidence, { html: layout = sheetHtml, size = SHEET } = {}) {
  const bySheet = new Map()
  for (const e of evidence) bySheet.set(e.sheet, [...(bySheet.get(e.sheet) ?? []), e])
  await withBrowser(async (page) => {
    await page.setViewportSize({ width: size.width, height: size.height })
    for (const [sheet, cells] of bySheet) {
      const html = join(dir, `${sheet}.html`)
      mkdirSync(dirname(html), { recursive: true })
      writeFileSync(
        html,
        layout(
          cells.filter((e) => e.renders.every((r) => existsSync(join(dir, r)))),
          dir,
        ),
      )
      // a busy machine sometimes fails a capture; one more try, then go on to the next sheet
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await page.goto(pathToFileURL(html).href)
          await page.waitForFunction(() => [...document.images].every((i) => i.complete))
          await page.screenshot({ path: join(dir, sheet), type: 'jpeg', quality: 85 })
          break
        } catch (err) {
          console.error(
            `${join(dir, sheet)} (try ${attempt}): ${/** @type {Error} */ (err).message}`,
          )
        }
      }
      rmSync(html)
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const dir of process.argv.slice(2)) {
    const started = Date.now()
    const evidence = JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8'))
    await renderEvidence(dir, evidence)
    await writeSheets(dir, evidence)
    const missing = evidence.filter((e) => e.renders.some((r) => !existsSync(join(dir, r))))
    console.log(
      `${dir}: ${evidence.length} template(s), ${Math.round((Date.now() - started) / 1000)} s${
        missing.length ? `, NOT rendered: ${missing.map((e) => e.id).join(' ')}` : ''
      }`,
    )
  }
}
