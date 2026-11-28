#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Render templates with the editor's real PageRenderer and report text problems.
 *   node tools/render.mjs <slug…> [--pages 1,3] [--scale 1] [--out dir] [--roles] [--deco]
 *   node tools/render.mjs <slug…> --time <ms[,ms…]> [--pages n] [--out dir]
 *   node tools/render.mjs <slug…> --fly-through-t <t[,t…]> [--pages n] [--scale 1] [--out dir]
 * Use --file <path> in place of <slug…> to render a template JSON from any directory.
 * The output folder takes its name from the template's id.
 * Writes .render/<slug>/p<N>.png + measure.json. Look at every PNG.
 * --time draws each moment as the video export does (element times, motion, captions)
 *        through the CLI's `render --time` (lib/render-at-time.mjs): .render/<slug>/t<ms>.png,
 *        on the video's clock, or p<n>-t<ms>.png on scene n's with --pages n.
 * --fly-through-t draws a template's fly-through at driver values between its stops (1.5: halfway
 *        from the second slide to the third), the slides laid out as Present shows the move:
 *        .render/<slug>/s<t>.png (docs/spec/fly-through.md, 2.4); a website's page n with
 *        --pages n. Without it, every page shows the fly-through at its own stop behind it.
 * --roles draws each element's role as a labelled outline, and the page's role.
 * --deco draws each decoration kind: solid where the element carries it, dashed where
 *        tools/infer-deco-core.mjs proposes it ("?" when unsure), grey where nothing fits.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  viewportOf,
  withRenderPage,
} from './lib/browser.mjs'
import { DECO_CONFIDENT, inferTemplateDeco } from './infer-deco-core.mjs'
import { parseTimes, renderAtTime } from './lib/render-at-time.mjs'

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
const timeArg = opt('--time')
const flyThroughArg = opt('--fly-through-t')
const scale = Number(opt('--scale') ?? 1)
const outRoot = opt('--out') ?? join(TEMPLATES_ROOT, '.render')
const takesFile = args.includes('--file')
const fileArg = opt('--file')
const slugs = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
if (takesFile ? !fileArg || slugs.length : !slugs.length) {
  console.error(
    'usage: node tools/render.mjs (<slug…> | --file <path>) [--pages 1,3] [--scale 1] [--out dir] [--roles] [--deco]\n' +
      '       node tools/render.mjs (<slug…> | --file <path>) --time <ms[,ms…]> [--pages n] [--out dir]\n' +
      '       node tools/render.mjs (<slug…> | --file <path>) --fly-through-t <t[,t…]> [--pages n] [--scale 1] [--out dir]',
  )
  process.exit(2)
}

const fileTemplate = fileArg ? JSON.parse(readFileSync(fileArg, 'utf8')) : undefined
if (fileArg) {
  const id = fileTemplate?.id
  if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    console.error(`${fileArg}: set the template id to a slug such as road-snow`)
    process.exit(2)
  }
  slugs.push(id)
}
const loadTemplate = (slug) =>
  fileTemplate ??
  JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'templates', `${slug}.json`), 'utf8'))

// frames at a moment (AUTHORING.md, Frames at a moment): the CLI draws them
if (timeArg !== undefined) {
  const times = parseTimes(timeArg)
  const page = pagesArg ? Number(pagesArg) : undefined
  if (page !== undefined && !(Number.isInteger(page) && page >= 1)) {
    console.error('--time takes one scene with --pages n')
    process.exit(2)
  }
  // the browser Playwright installed, unless CHROME_PATH names another
  const { chromium } = await import('playwright')
  const env = { ...process.env }
  if (!env.CHROME_PATH) {
    const path = chromium.executablePath()
    if (existsSync(path)) env.CHROME_PATH = path
  }
  try {
    for (const slug of slugs)
      for (const file of renderAtTime({
        template: fileArg ? resolve(fileArg) : slug,
        out: join(outRoot, slug),
        times,
        page,
        env,
      }))
        console.log(`  ${file}`)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
  process.exit(0)
}

// the fly-through between its stops (docs/spec/fly-through.md, 2.4)
if (flyThroughArg !== undefined) {
  const drivers = flyThroughArg.split(',').map(Number)
  if (!drivers.length || drivers.some((t) => !Number.isFinite(t) || t < 0)) {
    console.error('--fly-through-t takes driver values of 0 or more, as 0,0.5,1')
    process.exit(2)
  }
  const pageIndex = pagesArg ? Number(pagesArg) - 1 : 0
  await withRenderPage(
    async (page) => {
      for (const slug of slugs) {
        const t = inlineAssetsForRender(loadTemplate(slug))
        const dir = join(outRoot, slug)
        mkdirSync(dir, { recursive: true })
        await page.setViewportSize({ width: Math.ceil(t.width), height: Math.ceil(t.height) })
        for (const driver of drivers) {
          await page.evaluate(
            ([tpl, d, i]) => window.__renderFlyThrough(tpl, d, i),
            [t, driver, pageIndex],
          )
          const file = join(dir, `s${driver}.png`)
          await page.locator('#artboard-page').screenshot({ path: file, scale: 'device' })
          console.log(`  ${file}`)
        }
      }
    },
    { deviceScaleFactor: scale },
  )
  process.exit(0)
}

let problems = 0
await withRenderPage(
  async (page) => {
    for (const slug of slugs) {
      const source = loadTemplate(slug)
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
        await page.setViewportSize(viewportOf(t, i))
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
