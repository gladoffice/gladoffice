// SPDX-License-Identifier: Apache-2.0
// The reader's view of one drawing, for an edit that has just rewritten its XML: the same
// fields a parse of the saved file gives.
import {
  emuToPx,
  picBorderOf,
  picTransformOf,
  readAnchorPos,
  rectFrac,
  runPictureAnchorOf,
} from '../parse'
import type { HfImage, Run } from '../types'

export function drawingSize(xml: string): { widthPx?: number; heightPx?: number } {
  const extent = /<wp:extent\b[^>]*>/.exec(xml)?.[0] ?? ''
  const cx = Number(/\bcx\s*=\s*["'](\d+)["']/.exec(extent)?.[1])
  const cy = Number(/\bcy\s*=\s*["'](\d+)["']/.exec(extent)?.[1])
  return {
    ...(cx > 0 ? { widthPx: emuToPx(cx) } : {}),
    ...(cy > 0 ? { heightPx: emuToPx(cy) } : {}),
  }
}

/** how much of its picture a drawing leaves out at each side, as parts of the whole */
export function drawingCrop(xml: string): HfImage['crop'] {
  const srcRect = /<a:srcRect\s[^>]*\/>/.exec(xml)?.[0]
  if (!srcRect || (xml.match(/<pic:pic[\s>]/g)?.length ?? 0) > 1) return undefined
  const side = (name: string) => rectFrac(srcRect, name)
  const crop = { l: side('l'), t: side('t'), r: side('r'), b: side('b') }
  return crop.l || crop.t || crop.r || crop.b ? crop : undefined
}

/** a run's DrawingML picture as the editor shows it */
export function drawingRunImage(drawingXml: string, dataUrl: string): NonNullable<Run['image']> {
  const border = picBorderOf(drawingXml)
  return {
    dataUrl,
    xml: drawingXml,
    ...drawingSize(drawingXml),
    ...(border ? { border } : {}),
    ...picTransformOf(drawingXml),
    ...runPictureAnchorOf(drawingXml),
  }
}

/** a header/footer drawing as the strip draws it: its size, crop and, floating, its place */
export function hfDrawingImage(frag: string, dataUrl: string): HfImage {
  const image: HfImage = { dataUrl, ...drawingSize(frag) }
  const crop = drawingCrop(frag)
  if (crop) image.crop = crop
  const anchorTag = /<wp:anchor[\s>][^>]*/.exec(frag)?.[0]
  if (anchorTag) {
    image.floating = true
    if (/behindDoc="(?:1|true)"/.test(anchorTag)) image.behind = true
    const wrap = /<wp:wrap(None|Square|Tight|Through|TopAndBottom)[\s/>]/.exec(frag)?.[1]
    if (wrap)
      image.wrap = wrap === 'TopAndBottom' ? 'topBottom' : (wrap.toLowerCase() as HfImage['wrap'])
    readAnchorPos(frag, image)
  }
  return image
}
