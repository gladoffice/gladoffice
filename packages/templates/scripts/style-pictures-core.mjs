// SPDX-License-Identifier: MIT
/**
 * Checks for the style pictures of the picture library (IMAGES.md, Style pictures): every
 * record of origin `stylepick` in assets/manifest.json, its picture and its thumbnail in
 * assets/img/thumb/, and that every accepted row of a stylepick stimuli manifest has been
 * imported. Used by scripts/validate.mjs and the tests.
 */
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ASSET_LIMITS, checkAsset, imageSize, loadAssets } from './assets-core.mjs'
import { stylePictureFile } from '@gladoffice/stylepick/picker/pictures'
import { PICTURE_FLAGS, STYLE_PICTURE_NAME_RE, STYLE_PICTURE_SUBJECTS } from './picture-library.mjs'

export const STYLE_PICTURE_ORIGIN = 'stylepick'
const HEX = /^#[0-9A-Fa-f]{6}$/

/** The first bytes of a file: enough for a WebP header and its size. */
export function readHead(path, length = 32) {
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    return buf.subarray(0, readSync(fd, buf, 0, length, 0))
  } finally {
    closeSync(fd)
  }
}

/** Width and height of a WebP file from its header, or null when it is not WebP. */
export function webpSize(path) {
  const head = readHead(path)
  if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WEBP')
    return null
  return imageSize(head, 'x.webp')
}

/** Names of the records of origin `stylepick`. */
export function stylePictureNames(manifest) {
  return Object.keys(manifest).filter((name) => manifest[name]?.origin === STYLE_PICTURE_ORIGIN)
}

/** Problems of one style picture's record, picture and thumbnail. */
export function checkStylePicture(name, assets, styles) {
  const meta = assets.manifest[name]
  const errors = checkAsset(name, assets)
  const at = (message) => errors.push(`style picture "${name}": ${message}`)
  const match = STYLE_PICTURE_NAME_RE.exec(name)
  if (!match) at('name must be [img<N>-]<style>--<still|scene|person>.webp')
  const file = join(assets.root, 'img', name)
  if (existsSync(file) && !webpSize(file)) at('not a WebP file')
  if (match) {
    const [, style, theme] = match
    if (JSON.stringify(meta.styles) !== JSON.stringify([style]))
      at(`styles must be ["${style}"], its name's style`)
    if (meta.subject !== STYLE_PICTURE_SUBJECTS[theme])
      at(`subject must be "${STYLE_PICTURE_SUBJECTS[theme]}" for the theme ${theme}`)
  }
  for (const id of Array.isArray(meta.styles) ? meta.styles : [])
    if (!styles.has(id)) at(`unknown style "${id}" (styles/styles.json)`)
  if (
    !Array.isArray(meta.palette) ||
    !meta.palette.length ||
    !meta.palette.every((c) => HEX.test(c))
  )
    at('palette must be a list of #rrggbb colours')
  if (meta.flags !== undefined) {
    if (!Array.isArray(meta.flags) || !meta.flags.length) at('flags must be a nonempty list')
    else
      for (const flag of meta.flags) if (!PICTURE_FLAGS.includes(flag)) at(`unknown flag "${flag}"`)
  }
  if (!/^[0-9a-f]{64}$/.test(meta.sha256 ?? '')) at('sha256 required')
  const thumb = meta.thumb
  const thumbFile = join(assets.root, 'img', 'thumb', name)
  if (!thumb || typeof thumb !== 'object') at('thumb { width, height, bytes } required')
  else if (!existsSync(thumbFile)) at('missing thumbnail in assets/img/thumb')
  else {
    const bytes = statSync(thumbFile).size
    const size = webpSize(thumbFile)
    if (!size) at('thumbnail is not a WebP file')
    else if (size.width !== thumb.width || size.height !== thumb.height)
      at(`thumbnail is ${size.width}×${size.height}, recorded ${thumb.width}×${thumb.height}`)
    else if (Math.abs(size.width / size.height - meta.width / meta.height) > 0.01)
      at(`thumbnail aspect ${size.width}×${size.height} differs from the picture's`)
    if (bytes !== thumb.bytes) at(`thumbnail bytes ${bytes} ≠ recorded ${thumb.bytes}`)
    if (bytes > ASSET_LIMITS.rasterBytes)
      at(`thumbnail too large (${bytes} > ${ASSET_LIMITS.rasterBytes} bytes)`)
  }
  return errors
}

/**
 * Problems of every style picture in `assets`, and thumbnails without their picture.
 * `styles` is the set of known style ids.
 */
export function checkStylePictures(styles, assets = loadAssets()) {
  const names = stylePictureNames(assets.manifest)
  const errors = names.flatMap((name) => checkStylePicture(name, assets, styles))
  const thumbs = join(assets.root, 'img', 'thumb')
  if (existsSync(thumbs))
    for (const name of readdirSync(thumbs))
      if (!name.startsWith('.') && !assets.manifest[name]?.thumb)
        errors.push(`thumbnail "thumb/${name}" has no picture record`)
  return errors
}

/**
 * Accepted rows of a stylepick stimuli manifest that have no matching picture record
 * (none, another origin, or another SHA-256): the import tool has not run for them.
 */
export function stimuliNotImported(rows, manifest) {
  const errors = []
  for (const row of rows) {
    if (row.status !== 'accepted') continue
    const record = manifest[stylePictureFile(row)]
    if (!record || record.origin !== STYLE_PICTURE_ORIGIN)
      errors.push(
        `stimulus "${row.id}" has no picture record: run tools/images/import-style-pictures.mjs`,
      )
    else if (record.sha256 !== row.sha256)
      errors.push(
        `stimulus "${row.id}" changed since its import: run tools/images/import-style-pictures.mjs`,
      )
  }
  return errors
}
