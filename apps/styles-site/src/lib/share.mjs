// SPDX-License-Identifier: Apache-2.0
// The share pictures (docs/spec/styles-site.md, Search engines): a 1200 × 630 JPEG per page
// that link previews show, drawn at build time (scripts/share.mjs) from a card that says what
// it shows. A card holds no text and no language, so every language of a page names the same
// file. Pure: the pages, the build and the renderer use it.
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const SHARE_WIDTH = 1200
export const SHARE_HEIGHT = 630
/** raised when the drawing changes, so every picture is drawn again */
const SHARE_VERSION = 2
/** how many style pictures a list's mosaic shows */
const MOSAIC = 6

/** @typedef {{ kind: 'style' | 'list'; pictures: string[] }} ShareCard */

/**
 * A style page's card: its landscape (else its first picture) with the GladOffice logo.
 * @param {import('./types').Style} style
 * @returns {ShareCard}
 */
export function styleCard(style) {
  const picture = style.pictures.find((p) => p.theme === 'scene') ?? style.pictures[0]
  return { kind: 'style', pictures: picture ? [picture.name] : [] }
}

/**
 * Home's, a family's, a sub-category's or the calendar's card: a mosaic of the still lifes of
 * its first styles (in the order given) with the GladOffice logo.
 * @param {readonly import('./types').Style[]} styles
 * @returns {ShareCard}
 */
export function listCard(styles) {
  const pictures = []
  for (const style of styles) {
    const still = style.pictures.find((p) => p.theme === 'still')
    if (still) pictures.push(still.name)
    if (pictures.length === MOSAIC) break
  }
  return { kind: 'list', pictures }
}

/** @param {ShareCard} card the file a card's picture is in, named by its content */
export const shareName = (card) =>
  `${createHash('sha256')
    .update(JSON.stringify([SHARE_VERSION, card]))
    .digest('hex')
    .slice(0, 16)}.jpg`

/** the render cache's copy of a card's picture */
export const shareCacheFile = (cache, name) => join(cache, 'share', name)

/**
 * Where the build writes a share picture: beside the previews, on the preview site's folder
 * when there is one, else in the style site's own `preview/` (Build and hosting, File count).
 * @param {string} repo
 * @param {string | undefined} site the preview site
 * @param {string} name
 */
export const shareOutFile = (repo, site, name) =>
  site
    ? join(repo, 'dist-styles-preview', 'share', name)
    : join(repo, 'dist-styles', 'styles', 'preview', 'share', name)

/**
 * The address a page's sharing data names: on the preview site, else under this origin's
 * `/styles/preview/` (absolute, through `absolute`).
 * @param {string | undefined} site the preview site
 * @param {(path: string) => string} absolute a path of this origin as a production address
 * @param {string} name
 */
export function shareUrl(site, absolute, name) {
  if (!site) return absolute(`/styles/preview/share/${name}`)
  return `${site.endsWith('/') ? site : `${site}/`}share/${name}`
}
