#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Review frames of templates' motion (docs/spec/motion.md, 7.9 and 7.11): each page played
 * by the show's own player, paused at six moments, as one strip per page; and, with
 * `--html`, the HTML export as self-contained pages that play in a browser.
 *
 *   node tools/motion-frames.mjs <id…> --out <dir> [--frames 6] [--width 320] [--html]
 *     [--from <dir>]
 *
 * --from reads the templates' JSON from another folder (an earlier version, for a
 * before-and-after review); pictures still come from this package's assets.
 *
 * Writes <dir>/<id>/p<N>.png (the strip, from the moments in <dir>/<id>/frames: five moments across the automatic run (denser early) and the
 * click steps, then the page 1.2 s after its last step, where loops and the camera show),
 * <dir>/<id>/frames.json (each page's run, clicks, loops and the moments taken) and, with
 * `--html`, <dir>/<id>/play.html (the deck, or the first page of a site, app or design).
 * Chromium by default (GLADOFFICE_RENDER_BROWSER picks another).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  TEMPLATES_ROOT,
  inlineAssetsForRender,
  viewportOf,
  withRenderPage,
} from './lib/browser.mjs'

const args = process.argv.slice(2)
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const out = opt('--out')
const count = Number(opt('--frames') ?? 6)
const thumb = Number(opt('--width') ?? 320)
const html = flag('--html')
const from = opt('--from') ?? join(TEMPLATES_ROOT, 'templates')
const ids = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
if (!out || !ids.length) {
  console.error(
    'usage: node tools/motion-frames.mjs <id…> --out <dir> [--frames 6] [--width 320] [--html]',
  )
  process.exit(2)
}

/** the export kind a template plays as */
const KINDS = {
  presentation: 'deck',
  video: 'deck',
  'mobile-video': 'deck',
  'social-story': 'deck',
  website: 'site',
  'mobile-app': 'app',
}

await withRenderPage(async (page) => {
  const strip = await page.context().browser().newPage()
  for (const id of ids) {
    const source = JSON.parse(readFileSync(join(from, `${id}.json`), 'utf8'))
    const t = { ...inlineAssetsForRender(source), kind: KINDS[source.category] ?? 'design' }
    const dir = join(out, id)
    const frames = join(dir, 'frames')
    mkdirSync(frames, { recursive: true })
    const report = []
    for (let i = 0; i < t.pages.length; i++) {
      const view = viewportOf(t, i)
      const height = Math.min(view.height, Math.round(t.width * 1.8))
      await page.setViewportSize({ width: view.width, height })
      const info = await page.evaluate(([tt, n]) => window.__playPage(tt, n), [t, i])
      // the automatic run, then each click step one after the other
      const starts = [0]
      for (const c of [info.auto, ...info.clicks.slice(0, -1)]) starts.push(starts.at(-1) + c)
      const total = starts.at(-1) + (info.clicks.at(-1) ?? info.auto) || 1
      // denser early, where entrances happen: (k / n)^1.6 of the run
      const moments = Array.from({ length: count - 1 }, (_, k) =>
        Math.round(total * ((k + 1) / (count - 1)) ** 1.6),
      )
      moments.push(total + 1200)
      const shots = []
      let clicked = 0
      for (const at of moments) {
        while (clicked < info.clicks.length && starts[clicked + 1] <= at) {
          await page.evaluate((ms) => window.__seek(ms), starts[clicked + 1])
          await page.evaluate(() => window.__click())
          clicked++
        }
        await page.evaluate((ms) => window.__seek(ms), at)
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        )
        // a page clip, not the element: loops never let an element be "stable"
        const file = join(frames, `p${i + 1}-${shots.length + 1}.png`)
        await page.screenshot({
          path: file,
          clip: { x: 0, y: 0, width: t.width, height },
          animations: 'allow',
        })
        shots.push({ at, file })
      }
      report.push({ page: i, ...info, moments })
      // the strip: the frames side by side, each labelled with its moment
      const h = Math.round((thumb * height) / t.width)
      await strip.setViewportSize({ width: (thumb + 6) * shots.length + 6, height: h + 30 })
      const sheet = join(frames, `p${i + 1}.html`)
      writeFileSync(
        sheet,
        `<body style="margin:0;background:#202124;font:12px system-ui;color:#ddd;display:flex;gap:6px;padding:6px">${shots
          .map(
            (s, k) =>
              `<figure style="margin:0"><img src="${s.file.split('/').pop()}" style="display:block;width:${thumb}px;height:${h}px;object-fit:cover;object-position:top"><figcaption style="padding-top:3px">${k === shots.length - 1 ? `after +1.2 s` : `${(s.at / 1000).toFixed(2)} s`}${info.clicks.length && s.at > info.auto ? ' (click)' : ''}</figcaption></figure>`,
          )
          .join('')}</body>`,
      )
      await strip.goto(pathToFileURL(sheet).href)
      await strip.screenshot({ path: join(dir, `p${i + 1}.png`) })
    }
    writeFileSync(join(dir, 'frames.json'), JSON.stringify(report, null, 1))
    if (html) {
      const exported = await page.evaluate((tt) => window.__exportHtml(tt), t)
      writeFileSync(join(dir, 'play.html'), exported.pages[0] ?? '')
    }
    console.log(`✓ ${id}  ${t.pages.length} page(s)`)
  }
})
