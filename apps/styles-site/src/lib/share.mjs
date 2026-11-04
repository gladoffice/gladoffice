// SPDX-License-Identifier: Apache-2.0
// The share pictures (docs/spec/styles-site.md, Search engines): a 1200 × 630 JPEG per page and
// language that link previews show, drawn at build time (scripts/share.mjs) from a card that
// says what it shows. A card's file is named by its content, so pages whose pictures would be
// the same (a style named alike in several languages) share one file. Pure: the pages, the
// build and the renderer use it.
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const SHARE_WIDTH = 1200
export const SHARE_HEIGHT = 630
/** raised when the drawing changes, so every picture is drawn again */
const SHARE_VERSION = 1
/** how many style pictures a list's mosaic shows */
const MOSAIC = 6

/** Languages that need a script-specific hosted face; the rest share Noto Sans. */
const OWN_SCRIPT = new Set(['zh', 'zh-TW', 'ja', 'ko', 'ar', 'he', 'hi', 'th'])
const scriptOf = (lang) => (OWN_SCRIPT.has(lang) ? lang : 'latin')

/**
 * @typedef {{
 *   kind: 'style' | 'list'
 *   script: string
 *   title: string
 *   pictures: string[]
 *   colours?: { ground: string; text: string; muted: string; primary: string }
 *   font?: { family: string; weight: number }
 * }} ShareCard
 */

/**
 * A style page's card: its landscape (else its first picture) beside its name in its display
 * face and light colours, with the GladOffice logo.
 * @param {import('./types').Style} style
 * @param {string} lang
 * @returns {ShareCard}
 */
export function styleCard(style, lang) {
  const picture = style.pictures.find((p) => p.theme === 'scene') ?? style.pictures[0]
  const { ground, text, muted, primary } = style.design.light
  return {
    kind: 'style',
    script: scriptOf(lang),
    title: style.names[lang],
    pictures: picture ? [picture.name] : [],
    colours: { ground, text, muted, primary },
    font: { family: style.design.display.family, weight: style.design.display.weight },
  }
}

/**
 * Home's, a sub-category's or the calendar's card: its title with the GladOffice logo beside a
 * mosaic of the still lifes of its first styles (in the order given).
 * @param {string} lang
 * @param {string} title
 * @param {readonly import('./types').Style[]} styles
 * @returns {ShareCard}
 */
export function listCard(lang, title, styles) {
  const pictures = []
  for (const style of styles) {
    const still = style.pictures.find((p) => p.theme === 'still')
    if (still) pictures.push(still.name)
    if (pictures.length === MOSAIC) break
  }
  return { kind: 'list', script: scriptOf(lang), title, pictures }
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
