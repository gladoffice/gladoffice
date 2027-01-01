#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Makes the thumbnails that the desktop app's Essentials download holds for the pictures in
 * templates (docs/spec/desktop.md, Offline mode): `assets/img/offline-thumb/<name>`, which
 * goes into the next picture pack. Run it after new templates or pictures came; it makes only
 * what is missing and names what no template needs any more.
 *
 *   node tools/offline-thumbs.mjs [--out <folder>]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { writeFileUnshared } from './packs/unshared.mjs'

const SIDE = 320
const QUALITY = 70
/** apps/desktop/electron/offline-pins.ts, SMALL: Essentials holds such a picture itself */
const SMALL = 12 * 1024
const AT_ONCE = 4

const webpIn = (folder) =>
  existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.webp')) : []

/** The WebP pictures of the templates in `root` that are large and have no thumbnail. */
export function needsThumb(root) {
  const used = new Set()
  for (const file of readdirSync(join(root, 'templates')))
    if (file.endsWith('.json'))
      for (const [, name] of readFileSync(join(root, 'templates', file), 'utf8').matchAll(
        /asset:([^"'\\)\s]+\.webp)/g,
      ))
        // A copy: V8's slice would keep the whole template's text, gigabytes over all of them.
        used.add(Buffer.from(name).toString())
  const img = join(root, 'assets/img')
  const have = new Set(webpIn(join(img, 'thumb')))
  return [...used]
    .filter((name) => !have.has(name) && statSync(join(img, name)).size > SMALL)
    .sort()
}

export async function makeThumbs(root, out) {
  const needed = needsThumb(root)
  const there = new Set(webpIn(out))
  const missing = needed.filter((name) => !there.has(name))
  const made = missing.length
  mkdirSync(out, { recursive: true })
  const work = async () => {
    for (let name; (name = missing.pop()) !== undefined;)
      writeFileUnshared(
        join(out, name),
        await sharp(join(root, 'assets/img', name))
          .resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: QUALITY, effort: 5 })
          .toBuffer(),
      )
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  const wanted = new Set(needed)
  const stale = [...there].filter((name) => !wanted.has(name))
  return { made, kept: there.size - stale.length, stale }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../packages/templates', import.meta.url))
  const { values } = parseArgs({ options: { out: { type: 'string' } } })
  const out = resolve(values.out ?? join(root, 'assets/img/offline-thumb'))
  const { made, kept, stale } = await makeThumbs(root, out)
  const bytes = webpIn(out).reduce((sum, name) => sum + statSync(join(out, name)).size, 0)
  console.log(`${made} made, ${kept} kept, ${(bytes / 1e6).toFixed(0)} MB in ${out}`)
  if (stale.length) console.log(`No template needs these any more:\n${stale.join('\n')}`)
}
