// SPDX-License-Identifier: Apache-2.0
// SVG artwork placed as a picture (docs/spec/svg-editor.md, Artwork in Design and Video):
// which SVG pictures move, their stills for still media, and Lottie files. String tests
// only, no parse: the canvas and the exports load this before anything heavier.
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement, Page } from '../types'

/** the namespace of the SVG editor's metadata in its saved files */
const EDITOR_NS = 'https://gladoffice.com/ns/svg/1'
const SVG_DATA_URL = /^data:image\/svg\+xml((?:;[^,;]*)*?)(;base64)?,/i
/** CSS keyframes, or a SMIL element (`<animate…`, `<set`), with or without a prefix */
const ANIMATION = /@keyframes|<(?:[\w-]+:)?(?:animate\w*|set)[\s/>]/i
/** a SMIL element, empty or with content */
const SMIL = /<((?:[\w-]+:)?(?:animate\w*|set))(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi
const STOP = '<style>*{animation:none!important}</style>'

/** an SVG file as given: its type or, without one, its name */
export const isSvgFile = (file: { type: string; name?: string }): boolean =>
  file.type === 'image/svg+xml' || (!file.type && /\.svg$/i.test(file.name ?? ''))

/** a `.json` file that may be a Lottie animation (`isLottie` decides once it is read) */
export const isJsonFile = (file: { type: string; name?: string }): boolean =>
  file.type === 'application/json' || /\.json$/i.test(file.name ?? '')

/** a Lottie animation: an object with numeric `fr`, `ip`, `op`, `w`, `h` and `layers` */
export function isLottie(value: unknown): value is {
  fr: number
  ip: number
  op: number
  w: number
  h: number
  layers: unknown[]
} {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    ['fr', 'ip', 'op', 'w', 'h'].every((key) => typeof v[key] === 'number') &&
    Array.isArray(v.layers)
  )
}

/** the markup an SVG data URL carries; null for anything else */
function svgText(src: string): string | null {
  const m = SVG_DATA_URL.exec(src)
  if (!m) return null
  const body = src.slice(m[0].length)
  try {
    return m[2]
      ? new TextDecoder().decode(fromBase64(body.replace(/\s+/g, '')))
      : decodeURIComponent(body)
  } catch {
    return m[2] ? null : body
  }
}

/** markup as an SVG data URL, UTF-8 in base64 */
export const svgDataUrl = (text: string): string =>
  `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(text))}`

/**
 * What an SVG picture is: null for anything but an SVG data URL; `animated` when it has
 * CSS keyframes or SMIL, `sampled` when it carries the SVG editor's metadata.
 */
export function svgArtworkOf(src: string): { animated: boolean; sampled: boolean } | null {
  const text = svgText(src)
  if (text === null) return null
  return { animated: ANIMATION.test(text), sampled: text.includes(EDITOR_NS) }
}

/**
 * An animated SVG picture without its animation: the SMIL elements removed and a closing
 * rule that stops every CSS animation. Any other picture comes back as it is.
 */
export function artworkStill(src: string): string {
  const text = svgText(src)
  if (text === null || !ANIMATION.test(text)) return src
  const still = text.replace(SMIL, '')
  const end = /<\/(?:[\w-]+:)?svg\s*>(?![\s\S]*<\/(?:[\w-]+:)?svg\s*>)/i.exec(still)
  return svgDataUrl(end ? still.slice(0, end.index) + STOP + still.slice(end.index) : still)
}

/** the elements with each picture's `src` swapped by `swap`; the same array when none is */
function swapPictures(els: CanvasElement[], swap: (src: string) => string): CanvasElement[] {
  let changed = false
  const out = els.map((el) => {
    if (el.type === 'group') {
      const children = swapPictures(el.children, swap)
      if (children === el.children) return el
      changed = true
      return { ...el, children }
    }
    if (el.type !== 'image' || !el.src) return el
    const src = swap(el.src)
    if (src === el.src) return el
    changed = true
    return { ...el, src }
  })
  return changed ? out : els
}

/** the page with its animated SVG pictures still (`artworkStill`); the same page when none */
export function stillPage(page: Page): Page {
  const elements = swapPictures(page.elements, artworkStill)
  return elements === page.elements ? page : { ...page, elements }
}

/**
 * The document for PowerPoint: each animated SVG picture is its still as a PNG (`png`
 * draws it), so no SVG of it goes beside the PNG; where `png` fails, the still SVG. The
 * document is not changed.
 */
export async function withArtworkStills(
  doc: ArtboardDocument,
  png: (stillSrc: string) => Promise<string | null>,
): Promise<ArtboardDocument> {
  const stills = new Map<string, string>()
  const collect = (src: string) => {
    if (!stills.has(src) && svgArtworkOf(src)?.animated) stills.set(src, src)
    return src
  }
  for (const page of doc.pages) swapPictures(page.elements, collect)
  if (!stills.size) return doc
  for (const src of stills.keys()) {
    const still = artworkStill(src)
    stills.set(src, (await png(still).catch(() => null)) ?? still)
  }
  const pages = doc.pages.map((page) => {
    const elements = swapPictures(page.elements, (src) => stills.get(src) ?? src)
    return elements === page.elements ? page : { ...page, elements }
  })
  return { ...doc, pages }
}
