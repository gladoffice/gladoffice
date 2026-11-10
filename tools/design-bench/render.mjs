// SPDX-License-Identifier: Apache-2.0
// node render.mjs <round> [RUN...]: render each <section class="slide"> of <round>/runs/<RUN>/deck.html
// to a W×H PNG (arms.mjs: default 1920×1080, 1080×1350 with FORMAT=poster; clipped from the slide's top-left) and a 3-column contact sheet.
// Without RUN, every run of the round. Output per run: png/slide-NN.png, contact-sheet.png, render.json.
// SHEET_TILE (default 480) is a sheet tile's width, SHEET_PAD (default 10) the sheet's outer margin;
// SHEET_TILE=960 SHEET_PAD=0 matches the sheets of the blind folders of rounds 1-21.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { H, W, roundDir } from './arms.mjs'

/* global document, scrollX, scrollY -- page.evaluate callbacks run in the browser */

const [round, ...only] = process.argv.slice(2)
if (!round) throw new Error('usage: render.mjs <round> [RUN...]')
const runsDir = join(roundDir(round), 'runs')
const runs = only.length ? only : readdirSync(runsDir).sort()
const TILE = +(process.env.SHEET_TILE || 480),
  PAD = +(process.env.SHEET_PAD ?? 10)
const browser = await chromium.launch()
for (const run of runs) {
  const dir = join(runsDir, run),
    out = join(dir, 'png')
  mkdirSync(out, { recursive: true })
  const page = await browser.newPage({ viewport: { width: W, height: H } })
  // a deck whose network never settles (a hanging font request) still renders once loaded
  await page
    .goto(pathToFileURL(join(dir, 'deck.html')).href, { waitUntil: 'networkidle', timeout: 45000 })
    .catch(() => page.waitForLoadState('load'))
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  const info = await page.evaluate(() =>
    [...document.querySelectorAll('section.slide')].map((s) => {
      const r = s.getBoundingClientRect()
      return { w: r.width, h: r.height }
    }),
  )
  const fonts = [
    ...new Set(
      await page.evaluate(() =>
        [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
      ),
    ),
  ]
  const files = []
  for (let i = 0; i < info.length; i++) {
    const s = page.locator('section.slide').nth(i)
    await s.scrollIntoViewIfNeeded()
    const box = await s.boundingBox()
    const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }))
    const f = join(out, `slide-${String(i + 1).padStart(2, '0')}.png`)
    await page.screenshot({
      path: f,
      fullPage: true,
      clip: { x: box.x + scroll.x, y: box.y + scroll.y, width: W, height: H },
    })
    files.push(f)
  }
  await page.close()
  // three columns, fewer for a one- or two-page piece (a poster)
  const cols = Math.min(3, files.length)
  const sheet = await browser.newPage({
    viewport: { width: cols * TILE + (cols - 1) * 10 + 2 * PAD, height: 400 },
  })
  const imgs = files
    .map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`)
    .join('')
  await sheet.setContent(
    `<style>body{margin:0;padding:${PAD}px;background:#888;display:grid;grid-template-columns:repeat(${cols},${TILE}px);gap:10px}img{width:${TILE}px;height:${Math.round((TILE * H) / W)}px;display:block}</style>${imgs}`,
  )
  await sheet.screenshot({ path: join(dir, 'contact-sheet.png'), fullPage: true })
  await sheet.close()
  writeFileSync(
    join(dir, 'render.json'),
    JSON.stringify({ slides: info.length, sectionSizes: info, loadedFonts: fonts }, null, 2),
  )
  console.log(run, info.length, JSON.stringify(info.map((x) => `${x.w}x${x.h}`)), fonts.join(','))
}
await browser.close()
