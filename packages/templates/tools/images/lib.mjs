// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ASSETS_ROOT,
  ASSET_LIMITS,
  ASSET_NAME_RE,
  imageSize,
  svgProblems,
} from '../../scripts/assets-core.mjs'
import { NEW_PICTURE_SITE, pictureSite } from '../../scripts/picture-sites.mjs'
import { PICTURE_MEDIUMS } from '../../scripts/picture-records.mjs'
import { withBrowser } from '../lib/browser.mjs'

export function assertNewName(name, { force = false, root = ASSETS_ROOT } = {}) {
  if (!ASSET_NAME_RE.test(name))
    throw new Error(`bad asset name "${name}" (lowercase-slug.webp|svg|png|jpg)`)
  const exists = existsSync(join(root, 'img', name))
  if (!force && exists) throw new Error(`asset "${name}" exists — pick a new name or pass --force`)
  // a new picture goes on the open picture site (docs/spec/architecture.md, Pictures site);
  // replacing one keeps its name and site
  if (!exists && pictureSite(name) < NEW_PICTURE_SITE)
    throw new Error(
      `picture site img${pictureSite(name)} takes no new pictures: name it img${NEW_PICTURE_SITE}-… (newPictureName)`,
    )
}

/** code-art sources live in assets/src; never clobber one that belongs to another asset */
export function assertNewSource(rel, { force = false, root = ASSETS_ROOT } = {}) {
  if (!force && existsSync(join(root, rel)))
    throw new Error(
      `source "${rel}" exists (another asset's source?) — pick a new name or pass --force`,
    )
}

/** cache file stem for an API generation: the same request reuses it, any change misses */
export function generationCacheKey({ name, provider, model, prompt, size }) {
  const hash = createHash('sha256')
    .update(JSON.stringify([provider, model, prompt, size]))
    .digest('hex')
    .slice(0, 12)
  return `${name}-${hash}`
}

export function registerAsset(name, file, entry, { force = false, root = ASSETS_ROOT } = {}) {
  assertNewName(name, { force, root })
  if (name.endsWith('.svg')) {
    const problems = svgProblems(file.toString('utf8'))
    if (problems.length) throw new Error(problems.join('; '))
  }
  const size = imageSize(file, name)
  if (!size) throw new Error(`cannot read image size of ${name}`)
  writeFileUnshared(join(root, 'img', name), file)
  const manifestPath = join(root, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const full = { ...entry, width: size.width, height: size.height, bytes: file.length }
  manifest.assets = withRecord(manifest.assets, name, full)
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  return full
}

/**
 * A delivery sidecar's optional `medium` (IMAGES.md §9 and §12): the problem with it, if any,
 * and the manifest fields it gives (`{ medium }`, or none without one).
 * @param {{ medium?: unknown }} side
 * @returns {{ problem?: string, fields: { medium?: string } }}
 */
export function sidecarMedium(side) {
  if (side.medium === undefined) return { fields: {} }
  if (!(/** @type {readonly unknown[]} */ (PICTURE_MEDIUMS).includes(side.medium)))
    return { problem: `medium must be one of ${PICTURE_MEDIUMS.join(', ')}`, fields: {} }
  return { fields: { medium: /** @type {string} */ (side.medium) } }
}

/**
 * `assets` with `name` set to `record`, every other record in its place: a name already there
 * keeps its place; a new one goes before the first name that sorts after it (else at the end),
 * so writing one record never reorders the manifest.
 * @param {Record<string, unknown>} assets
 * @param {string} name
 * @param {unknown} record
 */
export function withRecord(assets, name, record) {
  if (Object.hasOwn(assets, name)) return { ...assets, [name]: record }
  const entries = Object.entries(assets)
  const at = entries.findIndex(([k]) => k.localeCompare(name) > 0)
  entries.splice(at < 0 ? entries.length : at, 0, [name, record])
  return Object.fromEntries(entries)
}

/**
 * Add manifest records, each right after the record it names (`after`), leaving every other
 * line of the manifest as it was. `records`: [{ after, name, record }]; a name already there
 * is replaced in its new place.
 */
export function insertManifestRecords(records, { root = ASSETS_ROOT } = {}) {
  const path = join(root, 'manifest.json')
  const file = JSON.parse(readFileSync(path, 'utf8'))
  const names = new Set(records.map((r) => r.name))
  const entries = Object.entries(file.assets).filter(([k]) => !names.has(k))
  for (const { after, name, record } of records)
    entries.splice(entries.findIndex(([k]) => k === after) + 1, 0, [name, record])
  file.assets = Object.fromEntries(entries)
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`)
}

/**
 * Decode any browser-readable image, downscale to maxSide, encode WebP under the byte budget.
 * `page`: a browser page to use (else a browser is started for this one picture).
 */
export async function encodeWebp(
  input,
  {
    maxSide = 2400,
    quality = 0.86,
    mime = 'image/png',
    page: open,
  } = /** @type {{ maxSide?: number, quality?: number, mime?: string, page?: import('playwright').Page }} */ ({}),
) {
  const run = async (page) => {
    const b64 = await page.evaluate(
      async ({ data, mime, maxSide, quality, limit }) => {
        const blob = await (await fetch(`data:${mime};base64,${data}`)).blob()
        const bmp = await createImageBitmap(blob)
        const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
        const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k))
        ;/** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d')).drawImage(
          bmp,
          0,
          0,
          c.width,
          c.height,
        )
        let q = quality
        let out = await c.convertToBlob({ type: 'image/webp', quality: q })
        while (out.size > limit && q > 0.6) {
          q -= 0.06
          out = await c.convertToBlob({ type: 'image/webp', quality: q })
        }
        if (out.type !== 'image/webp')
          throw new Error(`browser encoded ${out.type}, not image/webp`)
        const bytes = new Uint8Array(await out.arrayBuffer())
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000)
          bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return btoa(bin)
      },
      { data: input.toString('base64'), mime, maxSide, quality, limit: ASSET_LIMITS.rasterBytes },
    )
    return Buffer.from(b64, 'base64')
  }
  return open ? run(open) : withBrowser(run)
}

export const today = () => new Date().toISOString().slice(0, 10)

export function parseArgs(argv) {
  /** @type {{ _: string[] } & Record<string, any>} the arguments, then each --flag: its value, or true */
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) out[k] = true
      else out[k] = argv[++i]
    } else out._.push(a)
  }
  return out
}
