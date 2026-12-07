#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Before/after renders of changed template pages: a template as a git revision (or a folder of
 * template files) has it beside the file as it is now, as side-by-side WebP (or PNG) with the
 * changed texts outlined, and a contact sheet. Headless, in the artboard harness with the
 * hosted faces.
 *
 *   node tools/before-after.mjs --out DIR --list pages.json [--ref HEAD | --before-dir DIR]
 *        [--cols 2] [--per N] [--format webp|png] [--mobile]
 *
 * `--before-dir` takes the before versions from `<DIR>/<id>.json` instead of a revision.
 * `--mobile` adds, for a website page, a second pair: the exported page at 390 px, the
 * outlined texts in view (`NN-<id>-p<n>-390.<format>`).
 *
 * `pages.json` is `[{ "template": id, "page": 1, "ids": ["t1", …], "title": "…" }]` (pages count
 * from 1; `ids` the elements to outline, optional; `title` optional). On a tall page (a
 * website) only the band round the outlined elements is shown.
 */
import { execFileSync } from 'node:child_process'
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
  composeSheet,
  contactSheet,
  outline,
  readTemplate,
  shootPage,
} from './lib/sample-renders.mjs'

const rest = process.argv.slice(2)
const opt = (k, fallback) => {
  const i = rest.indexOf(k)
  return i >= 0 ? rest[i + 1] : fallback
}
const out = opt('--out')
const list = opt('--list')
if (!out || !list) {
  console.error(
    'usage: node tools/before-after.mjs --out DIR --list pages.json [--ref HEAD | --before-dir DIR] [--cols 2] [--per N] [--format webp|png] [--mobile]',
  )
  process.exit(2)
}
mkdirSync(out, { recursive: true })
const ref = opt('--ref', 'HEAD')
const beforeDir = opt('--before-dir')
const format = opt('--format', 'webp') === 'png' ? 'png' : 'webp'
const pages = JSON.parse(readFileSync(list, 'utf8'))

/** a template as the revision `ref` (or the folder `--before-dir`) has it */
const atRef = (id) =>
  beforeDir
    ? JSON.parse(readFileSync(join(beforeDir, `${id}.json`), 'utf8'))
    : JSON.parse(
        execFileSync('git', ['show', `${ref}:packages/templates/templates/${id}.json`], {
          cwd: TEMPLATES_ROOT,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
        }),
      )

/**
 * One page of a website as its web export draws it at 390 px, the outlined texts in view:
 * a PNG (base64), or null when none of the texts is drawn there.
 */
async function mobileShot(page, exported, template, index, ids) {
  const t = inlineAssetsForRender(template)
  t.kind = 'site'
  const urls = await page.evaluate(async (tpl) => {
    const { pages } = await window.__exportHtml(tpl)
    return pages.map((html) => URL.createObjectURL(new Blob([html], { type: 'text/html' })))
  }, t)
  await exported.setViewportSize({ width: 390, height: 844 })
  await exported.goto(urls[index], { waitUntil: 'load' })
  await exported.evaluate(() => document.fonts.ready)
  await exported.waitForTimeout(400)
  const box = await exported.evaluate((who) => {
    let top = Infinity
    let bottom = -Infinity
    for (const id of who)
      for (const n of /** @type {NodeListOf<HTMLElement>} */ (
        document.querySelectorAll(`[data-el-id="${id}"]`)
      )) {
        n.style.outline = '3px solid #ff1744'
        const r = n.getBoundingClientRect()
        if (r.width < 1 || r.height < 1) continue
        top = Math.min(top, r.top + scrollY)
        bottom = Math.max(bottom, r.bottom + scrollY)
      }
    return top < Infinity ? { top, bottom, height: document.documentElement.scrollHeight } : null
  }, ids)
  const shot = box
    ? await exported.screenshot({
        fullPage: true,
        clip: {
          x: 0,
          y: Math.max(0, box.top - 140),
          width: 390,
          height: Math.min(
            box.height - Math.max(0, box.top - 140),
            box.bottom - box.top + 280,
            1600,
          ),
        },
      })
    : null
  await page.evaluate((list) => list.forEach((u) => URL.revokeObjectURL(u)), urls)
  return shot ? shot.toString('base64') : null
}

const made = []
await withRenderPage(
  async (page) => {
    const sheet = await page.context().browser().newPage()
    // the export's pages are blobs of the page that made them: one context holds both
    let renderer = page
    let exported = null
    if (rest.includes('--mobile')) {
      const context = await page.context().browser().newContext({
        reducedMotion: 'reduce',
        deviceScaleFactor: 2,
      })
      renderer = await context.newPage()
      await renderer.goto(page.url())
      await renderer.waitForFunction(() => typeof window.__renderPage === 'function')
      exported = await context.newPage()
    }
    for (const [n, item] of pages.entries()) {
      const index = item.page - 1
      const shots = []
      let band
      let viewportWidth = 0
      for (const version of [atRef(item.template), readTemplate(item.template)]) {
        const inlined = inlineAssetsForRender(version)
        const { width, height } = viewportOf(inlined, index)
        viewportWidth = width
        await page.setViewportSize({ width, height })
        await page.evaluate(([tpl, i]) => window.__renderPage(tpl, i), [inlined, index])
        const bounds = item.ids?.length
          ? await outline(
              page,
              item.ids.map((id) => [id, '#ff1744']),
            )
          : null
        // the band round the first version's outlines, kept for the second so both match
        band ??= bounds
          ? bandOf(width, height, bounds.top, bounds.bottom)
          : bandOf(width, height, 0, 0)
        shots.push(await shootPage(page, width, height, band))
      }
      const title = item.title ?? `${item.template} p${item.page}`
      const label = beforeDir ? 'before' : `before (${ref})`
      const image = await composeSheet(
        sheet,
        shots,
        // a narrow page (a phone screen) has room for a short title only
        [`${label}   ${title}`.slice(0, viewportWidth < 600 ? 34 : 95), 'after'],
        format,
      )
      const stem = `${String(n + 1).padStart(2, '0')}-${item.template}-p${item.page}`
      const file = `${stem}.${format}`
      writeFileSync(join(out, file), Buffer.from(image, 'base64'))
      made.push(file)
      console.log(`  ${join(out, file)}`)
      // a website page at 390 px, as its export draws it
      if (rest.includes('--mobile') && readTemplate(item.template).category === 'website') {
        const pair = []
        for (const version of [atRef(item.template), readTemplate(item.template)])
          pair.push(await mobileShot(renderer, exported, version, index, item.ids ?? []))
        if (pair.every(Boolean)) {
          const both = await composeSheet(sheet, pair, ['before, at 390 px', 'after'], format)
          writeFileSync(join(out, `${stem}-390.${format}`), Buffer.from(both, 'base64'))
          console.log(`  ${join(out, `${stem}-390.${format}`)}`)
        }
      }
    }
    // the contact sheets: all pages on one, or `--per N` pages on each (contact-1.<format>, …)
    const per = Number(opt('--per', made.length || 1))
    for (let from = 0; from < made.length; from += per) {
      const imgs = made
        .slice(from, from + per)
        .map((f) => readFileSync(join(out, f)).toString('base64'))
      const sheetImage = await contactSheet(sheet, imgs, Number(opt('--cols', 2)), 1300, format)
      const name = per >= made.length ? `contact.${format}` : `contact-${from / per + 1}.${format}`
      writeFileSync(join(out, name), Buffer.from(sheetImage, 'base64'))
      console.log(`  ${join(out, name)}`)
    }
    await sheet.close()
    await exported?.close()
  },
  { deviceScaleFactor: 1 },
)
