// SPDX-License-Identifier: Apache-2.0
/**
 * SVG pictures in Docs (docs/spec/docs-insert-ui.md, SVG pictures): a picture block keeps
 * its SVG in `imageSvg` beside a PNG fallback in `imageDataUrl`, shows the SVG still and
 * saves it as Word does (an svgBlip over the PNG). String work only, but for `svgPng`,
 * which draws on a canvas.
 */
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

const SVG_DATA_URL = /^data:image\/svg\+xml((?:;[^,;]*)*?)(;base64)?,/i
/** CSS keyframes, or a SMIL element (`<animate…`, `<set`), with or without a prefix */
const ANIMATION = /@keyframes|<(?:[\w-]+:)?(?:animate\w*|set)[\s/>]/i
/** a SMIL element, empty or with content */
const SMIL = /<((?:[\w-]+:)?(?:animate\w*|set))(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi
const STOP = '<style>*{animation:none!important}</style>'
/** the text column an inserted picture is fitted to (image-actions.ts) */
export const SVG_MAX_WIDTH_PX = 620
/** the PNG fallback has twice the picture's pixels, at most this many on a side */
const MAX_CANVAS_SIDE = 4096

/** the markup an SVG data URL carries; null for anything else */
export function svgTextOf(src: string): string | null {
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

/** markup as base64 of its UTF-8 bytes, as `NewImage.svg` wants it */
export const svgBase64 = (text: string): string => toBase64(new TextEncoder().encode(text))

/** markup as an SVG data URL, UTF-8 in base64 */
export const svgDataUrl = (text: string): string => `data:image/svg+xml;base64,${svgBase64(text)}`

/**
 * An SVG without its animation: the SMIL elements removed and a closing rule that stops
 * every CSS animation (the artboard's `artworkStill`, on markup). A still one comes back
 * as it is.
 */
export function svgStill(text: string): string {
  if (!ANIMATION.test(text)) return text
  const still = text.replace(SMIL, '')
  const end = /<\/(?:[\w-]+:)?svg\s*>(?![\s\S]*<\/(?:[\w-]+:)?svg\s*>)/i.exec(still)
  return end ? still.slice(0, end.index) + STOP + still.slice(end.index) : still
}

const shown = new Map<string, string>()
/** what the page shows of a picture's `imageSvg`: its still, as a data URL (cached) */
export function svgPictureSrc(imageSvg: string): string {
  let src = shown.get(imageSvg)
  if (src === undefined) {
    const text = svgTextOf(imageSvg)
    src = text === null || !ANIMATION.test(text) ? imageSvg : svgDataUrl(svgStill(text))
    if (shown.size > 32) shown.clear()
    shown.set(imageSvg, src)
  }
  return src
}

const length = (value: string | undefined): number => {
  const m = value ? /^\s*([\d.]+)\s*(px)?\s*$/i.exec(value) : null
  return m ? Number(m[1]) : NaN
}

/** an SVG's size in px: its `width` and `height`, else its viewBox, else 300 × 150 */
export function svgSize(text: string): { width: number; height: number } {
  const tag = /<(?:[\w-]+:)?svg\b[^>]*>/i.exec(text)?.[0] ?? ''
  const attr = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find(Boolean)
  const box = (attr('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const boxW = box.length === 4 && box[2]! > 0 ? box[2]! : NaN
  const boxH = box.length === 4 && box[3]! > 0 ? box[3]! : NaN
  let width = length(attr('width'))
  let height = length(attr('height'))
  if (!(width > 0) && height > 0 && boxW > 0) width = (height * boxW) / boxH
  if (!(height > 0) && width > 0 && boxH > 0) height = (width * boxH) / boxW
  if (!(width > 0 && height > 0)) [width, height] = boxW > 0 ? [boxW, boxH] : [300, 150]
  return { width, height }
}

/** the display size of an inserted SVG: its own, scaled down to the text column */
export function svgFit(text: string, maxWidthPx = SVG_MAX_WIDTH_PX) {
  const natural = svgSize(text)
  const scale = Math.min(1, maxWidthPx / natural.width)
  return {
    widthPx: Math.max(1, Math.round(natural.width * scale)),
    heightPx: Math.max(1, Math.round(natural.height * scale)),
  }
}

/** draws an SVG's still as a PNG of `width` × `height` CSS px; base64 */
export type SvgRasterizer = (text: string, width: number, height: number) => Promise<string>

/** The PNG fallback of an SVG: its still, drawn at twice its display size on a canvas. */
export const svgPng: SvgRasterizer = async (text, width, height) => {
  const fit = Math.min(1, MAX_CANVAS_SIDE / (2 * Math.max(width, height)))
  const w = Math.max(1, Math.round(2 * width * fit))
  const h = Math.max(1, Math.round(2 * height * fit))
  // a sized root: an SVG with width="100%" or none would decode at 300 × 150
  const sized = svgStill(text).replace(/<((?:[\w-]+:)?svg)\b[^>]*>/i, (tag) =>
    tag
      .replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
      .replace(/^<([\w:-]+)/, `<$1 width="${w}" height="${h}"`),
  )
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(image, 0, 0, w, h)
    const png = canvas.toDataURL('image/png').split(',')[1]
    if (!png) throw new Error('Canvas unreadable')
    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The attributes of a new SVG picture block: the SVG, its PNG fallback and its size. */
export async function svgPictureAttrs(
  text: string,
  size: { widthPx: number; heightPx: number },
  rasterize: SvgRasterizer = svgPng,
): Promise<Record<string, unknown>> {
  const png = await rasterize(text, size.widthPx, size.heightPx)
  return {
    blockType: 'image',
    imageDataUrl: `data:image/png;base64,${png}`,
    imageSvg: svgDataUrl(text),
    imageWidthPx: size.widthPx,
    imageHeightPx: size.heightPx,
    genImage: { base64: png, mime: 'image/png', svg: svgBase64(text), ...size },
  }
}
