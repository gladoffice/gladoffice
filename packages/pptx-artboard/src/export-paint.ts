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
  /**
   * `smartart`: a SmartArt frame of the file, whose outline we do not read, became loose shapes;
   * `smartart-shapes`: a diagram saved as its shapes, without its outline (docs/spec/smartart.md);
   * `show-setting`: a Set Up Slide Show setting (`element`: `loop` or `showAnimation`) the
   * deck's presProps part could not take
   */
  kind:
    | CanvasElement['type']
    | 'image-source'
    | 'animation-effect'
    | 'workbook'
    | 'equation'
    | 'smartart'
    | 'smartart-shapes'
    | 'show-setting'
    | 'scaled'
  /** the element's name or id */
  element: string
}

/**
 * What an export notice says (docs/spec/pptx-mapping.md, Lossy on export): each element, or
 * element's picture, the file leaves out, by 1-based slide and kind, and apart, whose elements
 * are in the file: the animation effects played as another or left out, how many changed charts
 * lost the workbook their data came from, the SmartArt diagrams written as their shapes, and
 * whether a save could not write a Set Up Slide Show setting.
 */
export function exportLosses(notice: readonly ExportNotice[]): {
  lost: { slide: number; kind: string }[]
  effects: string[]
  workbooks: number
  /** the 1-based slides whose SmartArt is in the file as shapes */
  smartArtAsShapes: number[]
  showSettings?: true
  /** the pages were scaled into the sizes PowerPoint opens */
  scaled: boolean
} {
  const inFile = new Set<ExportNotice['kind']>([
    'animation-effect',
    'workbook',
    'smartart-shapes',
    'show-setting',
    'scaled',
  ])
  const lost = notice
    .filter((n) => !inFile.has(n.kind))
    .map((n) => ({ slide: n.page + 1, kind: n.kind === 'image-source' ? 'picture' : n.kind }))
  const effects = notice.filter((n) => n.kind === 'animation-effect').map((n) => n.element)
  const workbooks = notice.filter((n) => n.kind === 'workbook').length
  const scaled = notice.some((n) => n.kind === 'scaled')
  const smartArtAsShapes = notice.filter((n) => n.kind === 'smartart-shapes').map((n) => n.page + 1)
  return {
    lost,
    effects: [...new Set(effects)],
    workbooks,
    smartArtAsShapes,
    scaled,
    ...(notice.some((n) => n.kind === 'show-setting') ? { showSettings: true as const } : {}),
  }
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
 * Fill's crop (docs/spec/editors/design-slides-more.md, Format Background): the share of the
 * picture (`size`, its pixels) cut from each side, in OOXML's 1/1000 %, so that the rest has
 * the box's aspect and keeps the picture's centre; a stretched `a:srcRect` with it covers the
 * box. Only the sides that are cut are named.
 */
export function coverCrop(
  size: { w: number; h: number },
  boxW: number,
  boxH: number,
): { l?: number; t?: number; r?: number; b?: number } {
  const box = boxW / Math.max(boxH, 1e-9)
  const picture = size.w / Math.max(size.h, 1e-9)
  // the share of the width (a wider picture) or of the height (a taller one) that is cut
  const cut = Math.round(((1 - Math.min(box, picture) / Math.max(box, picture)) / 2) * 100000)
  if (cut <= 0) return {}
  return picture > box ? { l: cut, r: cut } : { t: cut, b: cut }
}

/** a stretched `<a:blipFill>` cropped to cover the box (Fill), as `coverCrop` cuts it */
function coverLook(xml: string, bytes: Uint8Array, boxW: number, boxH: number): string {
  const size = imageSizeFromBytes(bytes)
  if (!size) return xml
  const crop = Object.entries(coverCrop(size, boxW, boxH))
  if (!crop.length) return xml
  const rect = `<a:srcRect ${crop.map(([k, v]) => `${k}="${v}"`).join(' ')}/>`
  return xml.replace('<a:stretch>', () => `${rect}<a:stretch>`)
}

/**
 * The page's background picture over its fill: `<a:blipFill>` with `a:stretch` (Fill
 * cropped by `a:srcRect` to cover the slide) or `a:tile` at the tile's size, translucent
 * through `alphaModFix`; a stretched SVG also carries the SVG itself (`svgFill`).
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
  let look = blipLook(bg, image, picture.bytes)
  if (image.mode === 'fill')
    look = coverLook(look, picture.bytes, opened.deck.size.cx, opened.deck.size.cy)
  const after = svgFill(opened, slide, look, image)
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

/** a shape's picture or texture fill as its `<a:blipFill>` (Fill cropped to cover `box`, the
 * shape's size); false when the picture is missing */
export async function shapePicture(
  opened: OpenedPptx,
  slide: Slide,
  id: string,
  image: BackgroundImage,
  load: LoadImage,
  opacity: number,
  box: { width: number; height: number },
): Promise<boolean> {
  const picture = await load(image.src).catch(() => null)
  if (!picture || !EXTENSIONS.has(picture.ext)) return false
  if (!setElementImageFill(opened, slide, id, picture, { tile: image.mode === 'tile' }))
    return false
  const live = slide.elements.find((e) => e.id === id)
  if (live) {
    let look = blipLook(live.anchor.originalXml, image, picture.bytes, opacity)
    if (image.mode === 'fill') look = coverLook(look, picture.bytes, box.width, box.height)
    live.anchor.originalXml = svgFill(opened, slide, look, image)
  }
  return true
}

/**
 * A stretched (or filled) SVG picture fill with its SVG beside the PNG, as an SVG picture has. A tiled
 * one stays the PNG alone: `a:tile sx sy` scale the PNG's pixel size, which an SVG does not
 * share, and the SVG would come back without its tile size.
 */
const svgFill = (opened: OpenedPptx, slide: Slide, xml: string, image: BackgroundImage) =>
  (image.mode !== 'tile' && withSvgBlip(opened, slide, xml, image.src)) || xml

export function background(opened: OpenedPptx, slide: Slide, fill: Fill): void {
  if (typeof fill === 'string') {
    const color = hexColor(fill)
    if (color) setSlideBackground(opened, slide, color)
    return
  }
  const patch = gradient(fill)
  if (patch) setSlideBackground(opened, slide, patch)
}
