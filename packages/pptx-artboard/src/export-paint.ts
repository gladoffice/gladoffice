// SPDX-License-Identifier: Apache-2.0
// PPTX export: loading pictures, placement, fills and slide backgrounds (export.ts).
import type { BackgroundImage, CanvasElement, Fill } from '@gladoffice/artboard/model'
import {
  setElementImageFill,
  setSlideBackground,
  setSlideBackgroundImage,
  type GradientFillPatch,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { imageDpiFromBytes, imageSizeFromBytes } from '@gladoffice/pptx-render'
import { withSvgBlip } from './svg-blip'
import { emu, hexColor, ooxmlAngle } from './units'
import { fromBase64 } from '@gladoffice/platform/base64'

/** Image bytes for a `src`; null leaves the picture out (and names it in the notice). */
export type LoadImage = (src: string) => Promise<{ bytes: Uint8Array; ext: string } | null>

export interface ExportNotice {
  page: number
  kind: CanvasElement['type'] | 'image-source' | 'animation-effect'
  /** the element's name or id */
  element: string
}

export const EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff'])

/** `data:` URLs decode here; the host supplies everything else (no network by default). */
export const loadDataUrl: LoadImage = async (src) => {
  const m = /^data:image\/([a-z+]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src)
  const ext = m?.[1]!.toLowerCase().replace('jpeg', 'jpg')
  if (!m || !ext || !EXTENSIONS.has(ext)) return null
  return { bytes: fromBase64(m[2]!), ext }
}

export const offset = (el: CanvasElement) => ({
  x: emu(el.x),
  y: emu(el.y),
  cx: Math.max(1, emu(el.width)),
  cy: Math.max(1, emu(el.height)),
})

export function rotate(el: SlideElement, degrees: number): void {
  if (!degrees) return
  el.transform = { ...el.transform, rot: Math.round(degrees * 60000) }
  el.dirtyTransform = true
}

/** A colour with the element's opacity folded into its alpha. */
export function withOpacity(css: string, opacity: number): string | null {
  const color = hexColor(css)
  if (!color) return null
  const alpha = (color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1) * opacity
  return alpha >= 0.999
    ? color.slice(0, 7)
    : color.slice(0, 7) +
        Math.round(alpha * 255)
          .toString(16)
          .padStart(2, '0')
          .toUpperCase()
}

export function gradient(fill: Exclude<Fill, string>): GradientFillPatch | null {
  const stops = fill.stops.flatMap((s) => {
    const color = hexColor(s.color)
    return color ? [{ pos: s.offset, color }] : []
  })
  if (stops.length < 2) return null
  return {
    stops,
    ...(fill.type === 'radial' ? { radial: true } : { angle: ooxmlAngle(fill.angle) }),
  }
}

/**
 * The page's background picture over its fill: `<a:blipFill>` with `a:stretch` or
 * `a:tile` at the tile's size, translucent through `alphaModFix`; a stretched SVG also
 * carries the SVG itself (`svgFill`).
 */
export async function backgroundImage(
  opened: OpenedPptx,
  slide: Slide,
  image: BackgroundImage,
  load: LoadImage,
): Promise<boolean> {
  const picture = await load(image.src).catch(() => null)
  if (!picture || !EXTENSIONS.has(picture.ext)) return false
  if (!setSlideBackgroundImage(opened, slide, picture, image.mode === 'tile')) return false
  const bg = /<p:bg>[\s\S]*?<\/p:bg>/.exec(slide.bodyPrefix)?.[0]
  if (!bg) return true
  const after = svgFill(opened, slide, blipLook(bg, image, picture.bytes), image)
  if (after !== bg) slide.bodyPrefix = slide.bodyPrefix.replace(bg, () => after)
  return true
}

/** a written `<a:blipFill>`'s transparency (`alphaModFix`, with the opacity of the shape
 * it fills) and tile size (`a:tile sx sy`) */
function blipLook(xml: string, image: BackgroundImage, bytes: Uint8Array, opacity = 1): string {
  const alpha = (1 - (image.transparency ?? 0)) * opacity
  if (alpha < 0.999)
    xml = xml.replace(
      /<a:blip ([^>]*?)\/>/,
      `<a:blip $1><a:alphaModFix amt="${Math.round(Math.max(0, alpha) * 100000)}"/></a:blip>`,
    )
  const size = image.mode === 'tile' && image.tile ? imageSizeFromBytes(bytes) : undefined
  if (size && image.tile) {
    // one picture px is 144/dpi page px (PowerPoint lays dpi-less bitmaps out at 144 dpi)
    const dpi = imageDpiFromBytes(bytes)
    const sx = image.tile.width / (size.w * (144 / (dpi?.x ?? 144)))
    const sy = image.tile.height / (size.h * (144 / (dpi?.y ?? 144)))
    xml = xml.replace(
      'sx="100000" sy="100000"',
      `sx="${Math.round(sx * 100000)}" sy="${Math.round(sy * 100000)}"`,
    )
  }
  return xml
}

/** a shape's picture or texture fill as its `<a:blipFill>`; false when the picture is missing */
export async function shapePicture(
  opened: OpenedPptx,
  slide: Slide,
  id: string,
  image: BackgroundImage,
  load: LoadImage,
  opacity: number,
): Promise<boolean> {
  const picture = await load(image.src).catch(() => null)
  if (!picture || !EXTENSIONS.has(picture.ext)) return false
  if (!setElementImageFill(opened, slide, id, picture, { tile: image.mode === 'tile' }))
    return false
  const live = slide.elements.find((e) => e.id === id)
  if (live)
    live.anchor.originalXml = svgFill(
      opened,
      slide,
      blipLook(live.anchor.originalXml, image, picture.bytes, opacity),
      image,
    )
  return true
}

/**
 * A stretched SVG picture fill with its SVG beside the PNG, as an SVG picture has. A tiled
 * one stays the PNG alone: `a:tile sx sy` scale the PNG's pixel size, which an SVG does not
 * share, and the SVG would come back without its tile size.
 */
const svgFill = (opened: OpenedPptx, slide: Slide, xml: string, image: BackgroundImage) =>
  (image.mode === 'stretch' && withSvgBlip(opened, slide, xml, image.src)) || xml

export function background(opened: OpenedPptx, slide: Slide, fill: Fill): void {
  if (typeof fill === 'string') {
    const color = hexColor(fill)
    if (color) setSlideBackground(opened, slide, color)
    return
  }
  const patch = gradient(fill)
  if (patch) setSlideBackground(opened, slide, patch)
}
