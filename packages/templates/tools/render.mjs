#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Render templates with the editor's real PageRenderer and report text problems.
 *   node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir] [--roles] [--deco]
 * Writes .render/<slug>/p<N>.png + measure.json. Look at every PNG.
 * --roles draws each element's role as a labelled outline, and the page's role.
 * --deco draws each decoration kind: solid where the element carries it, dashed where
 *        tools/infer-deco-core.mjs proposes it ("?" when unsure), grey where nothing fits.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'
import { DECO_CONFIDENT, inferTemplateDeco } from './infer-deco-core.mjs'

const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const rolesAt = args.indexOf('--roles')
const roles = rolesAt >= 0 && !!args.splice(rolesAt, 1)
const decoAt = args.indexOf('--deco')
const deco = decoAt >= 0 && !!args.splice(decoAt, 1)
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
    'usage: node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir] [--roles] [--deco]',
  )
  process.exit(2)
}

let problems = 0
await withRenderPage(
  async (page) => {
    for (const slug of slugs) {
      const source = JSON.parse(
        readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8'),
      )
      if (deco) proposeDeco(source)
      const t = inlineAssetsForRender(source)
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
          ([tpl, idx, withRoles, withDeco]) =>
            window.__renderPage(tpl, idx, { roles: withRoles, deco: withDeco }),
          [t, i, roles, deco],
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

/** marks each element without a kind with what infer-deco proposes, for the overlay */
function proposeDeco(t) {
  let manifest
  const asset = (src) => {
    manifest ??= JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'assets', 'manifest.json'), 'utf8'))
    return src?.startsWith('asset:') ? manifest.assets[src.slice(6)] : undefined
  }
  for (const { index, elements } of inferTemplateDeco(t, asset)) {
    const visit = (els) => {
      for (const el of els) {
        const r = elements.get(el.id)
        if (r && el.deco === undefined && !el.role)
          el.decoProposal = { ...r, sure: r.confidence >= DECO_CONFIDENT }
        if (el.type === 'group') visit(el.children)
      }
    }
    visit(t.pages[index].elements)
  }
}
