#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Code-drawn artwork → registered asset. The source (HTML with inline <script>/<canvas>,
 * or a standalone SVG) is kept in assets/src so the image stays reproducible/editable.
 *   node tools/images/art.mjs <source.html|source.svg> --name <slug> --size 1600x1000 \
 *     --kind illustration --author "<model>" [--keep-svg] [--description "…"] [--force] \
 *     [--scale 1.5] [--transparent] [--license MIT --credit "<source> (MIT, Copyright …)"]
 * HTML sources must draw at the given viewport size and set window.__artReady = true when done.
 * --scale renders at that device scale (a 1440×900 page at 1.5 gives 2160×1350 pixels);
 * --transparent keeps the page's transparent ground as alpha (a layer or a cut-out).
 * --license MIT needs --credit: code adapted from an MIT source (IMAGES.md §9).
 */
import { copyFileSync, readFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ASSETS_ROOT } from '../../scripts/assets-core.mjs'
import { withBrowser } from '../lib/browser.mjs'
import {
  assertNewName,
  assertNewSource,
  encodeWebp,
  parseArgs,
  registerAsset,
  today,
} from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const src = a._[0]
if (!src || !a.name || !a.size || !a.kind || !a.author) {
  console.error(
    'usage: art.mjs <source.html|svg> --name <slug> --size WxH --kind <kind> --author "<model>" [--keep-svg]',
  )
  process.exit(2)
}
const [w, h] = String(a.size).split('x').map(Number)
const scale = Number(a.scale ?? 1)
const license = a.license ?? 'CC0-1.0'
if (license !== 'CC0-1.0' && !a.credit) {
  console.error('--license other than CC0-1.0 needs --credit (IMAGES.md §9)')
  process.exit(2)
}
const ext = extname(src).slice(1)
const keepSvg = ext === 'svg' && a['keep-svg']
const name = `${a.name}.${keepSvg ? 'svg' : 'webp'}`
assertNewName(name, { force: !!a.force })
const sourceRel = `src/${a.name}.${ext}`
assertNewSource(sourceRel, { force: !!a.force })
copyFileSync(resolve(src), join(ASSETS_ROOT, sourceRel))

let file
if (keepSvg) file = readFileSync(resolve(src))
else {
  const png = await withBrowser(
    async (page) => {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(pathToFileURL(resolve(src)).href)
      if (ext === 'html')
        await page.waitForFunction(() => window.__artReady === true, null, { timeout: 60_000 })
      await page.evaluate(() => document.fonts.ready)
      return page.screenshot({
        clip: { x: 0, y: 0, width: w, height: h },
        omitBackground: !!a.transparent,
      })
    },
    { deviceScaleFactor: scale },
  )
  file = await encodeWebp(png)
}
const entry = registerAsset(
  name,
  file,
  {
    kind: a.kind,
    method: 'code',
    generator: `code-art (${ext}) rendered in Chromium`,
    author: a.author,
    license,
    ...(a.credit ? { credit: String(a.credit) } : {}),
    createdAt: today(),
    source: sourceRel,
    ...(a.description ? { description: a.description } : {}),
  },
  { force: !!a.force },
)
console.log(
  `✓ ${name} ${entry.width}×${entry.height} ${(entry.bytes / 1024).toFixed(0)} KB  (source ${basename(sourceRel)})`,
)
console.log(`  use in a template as  "src": "asset:${name}"`)
