#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Before/after renders of changed template pages: a template as a git revision has it beside
 * the file as it is now, as side-by-side WebP with the changed texts outlined, and a contact
 * sheet. Headless, in the artboard harness with the hosted faces.
 *
 *   node tools/before-after.mjs --out DIR --list pages.json [--ref HEAD] [--cols 2] [--per N]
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
  composeWebp,
  contactWebp,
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
    'usage: node tools/before-after.mjs --out DIR --list pages.json [--ref HEAD] [--cols 2] [--per N]',
  )
  process.exit(2)
}
mkdirSync(out, { recursive: true })
const ref = opt('--ref', 'HEAD')
const pages = JSON.parse(readFileSync(list, 'utf8'))

/** a template as the revision `ref` has it */
const atRef = (id) =>
  JSON.parse(
    execFileSync('git', ['show', `${ref}:packages/templates/templates/${id}.json`], {
      cwd: TEMPLATES_ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    }),
  )

const made = []
await withRenderPage(
  async (page) => {
    const sheet = await page.context().browser().newPage()
    for (const [n, item] of pages.entries()) {
      const index = item.page - 1
      const shots = []
      let band
      for (const version of [atRef(item.template), readTemplate(item.template)]) {
        const inlined = inlineAssetsForRender(version)
        const { width, height } = viewportOf(inlined, index)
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
      const webp = await composeWebp(sheet, shots, [
        `before (${ref})   ${title}`.slice(0, 95),
        'after',
      ])
      const file = `${String(n + 1).padStart(2, '0')}-${item.template}-p${item.page}.webp`
      writeFileSync(join(out, file), Buffer.from(webp, 'base64'))
      made.push(file)
      console.log(`  ${join(out, file)}`)
    }
    // the contact sheets: all pages on one, or `--per N` pages on each (contact-1.webp, …)
    const per = Number(opt('--per', made.length || 1))
    for (let from = 0; from < made.length; from += per) {
      const imgs = made
        .slice(from, from + per)
        .map((f) => readFileSync(join(out, f)).toString('base64'))
      const webp = await contactWebp(sheet, imgs, Number(opt('--cols', 2)), 1300)
      const name = per >= made.length ? 'contact.webp' : `contact-${from / per + 1}.webp`
      writeFileSync(join(out, name), Buffer.from(webp, 'base64'))
      console.log(`  ${join(out, name)}`)
    }
    await sheet.close()
  },
  { deviceScaleFactor: 1 },
)
