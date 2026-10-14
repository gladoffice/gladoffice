#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Render templates with the editor's real PageRenderer and report text problems.
 *   node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir] [--roles]
 * Writes .render/<slug>/p<N>.png + measure.json. Look at every PNG.
 * --roles draws each element's role as a labelled outline, and the page's role.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'

const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const rolesAt = args.indexOf('--roles')
const roles = rolesAt >= 0 && !!args.splice(rolesAt, 1)
const pagesArg = opt('--pages')
const scale = Number(opt('--scale') ?? 1)
const outRoot = opt('--out') ?? join(TEMPLATES_ROOT, '.render')
const slugs = args.map((a) =>
  a
    .split('/')
    .pop()
    .replace(/\.json$/, ''),
)
if (!slugs.length) {
  console.error(
    'usage: node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir] [--roles]',
  )
  process.exit(2)
}

let problems = 0
await withRenderPage(
  async (page) => {
    for (const slug of slugs) {
      const t = inlineAssetsForRender(
        JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8')),
      )
      const pages = pagesArg
        ? pagesArg.split(',').map((n) => Number(n) - 1)
        : t.pages.map((_, i) => i)
      const dir = join(outRoot, slug)
      mkdirSync(dir, { recursive: true })
      const report = {}
      for (const i of pages) {
        // long web pages render at their full height
        await page.setViewportSize({ width: t.width, height: t.pages[i].height ?? t.height })
        await page.evaluate(
          ([tpl, idx, withRoles]) => window.__renderPage(tpl, idx, { roles: withRoles }),
          [t, i, roles],
        )
        const file = join(dir, `p${i + 1}.png`)
        await page.locator('#artboard-page').screenshot({ path: file, scale: 'device' })
        report[`p${i + 1}`] = await page.evaluate(() => window.__measure())
        problems += report[`p${i + 1}`].length
        console.log(
          `  ${file}${report[`p${i + 1}`].length ? `  ⚠ ${report[`p${i + 1}`].length} issue(s)` : ''}`,
        )
      }
      writeFileSync(join(dir, 'measure.json'), JSON.stringify(report, null, 2))
    }
  },
  { deviceScaleFactor: scale },
)
console.log(
  problems ? `⚠ ${problems} text/layout issue(s) — see measure.json` : '✓ no text/layout issues',
)
