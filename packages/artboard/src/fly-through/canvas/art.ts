// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas decoration's picture (docs/spec/fly-through.md, 10.4): its element as SVG
 * markup, made by the SVG export (`pageToSvg`), the element at its own box's top left and
 * unturned (the layer turns the box). Editor side: `loadFlyThroughKind` hands it to the kind with
 * `setCanvasArt`, and the HTML export writes its markup into the fly-through data; the exported
 * runtime never carries it.
 */
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { CanvasDecoration, CanvasFlyThrough } from '../../types-fly-through'
import { pageToSvg } from '../../export/svg'
import { measureTextLines } from '../../export/measureText'
import { collectFonts, embeddedFontCss, fontDataUrl } from '../../fonts/embed'
import { artPrefix, type CanvasArt } from './paint'

/** a one-element page holding the decoration at its box's origin */
function artDoc(element: CanvasElement): ArtboardDocument {
  const page = {
    id: 'canvas-art',
    background: 'transparent',
    elements: [{ ...element, x: 0, y: 0, rotation: 0 } as CanvasElement],
  }
  return {
    width: Math.max(1, element.width),
    height: Math.max(1, element.height),
    pages: [page],
  } as unknown as ArtboardDocument
}

/** the decoration's SVG markup, every id in it prefixed with `prefix` */
export function decorationSvg(d: CanvasDecoration, prefix: string): string {
  const measure = typeof document === 'undefined' ? undefined : measureTextLines
  try {
    return pageToSvg(artDoc(d.element), 0, { measure, prefix })
  } catch {
    return ''
  }
}

/** the font faces the decorations' text needs, as CSS (the stills embed them) */
export async function decorationFontCss(decorations: CanvasDecoration[]): Promise<string> {
  try {
    const pages = decorations.map((d) => artDoc(d.element).pages[0]!)
    const { fonts } = await collectFonts(pages)
    return fonts.length ? embeddedFontCss(fonts, fontDataUrl) : ''
  } catch {
    return ''
  }
}

export const canvasArt: CanvasArt = { svg: decorationSvg, css: decorationFontCss }

/** every decoration's markup by its element id: the exported runtime's data (10.4) */
export function canvasArtData(flyThrough: CanvasFlyThrough): Record<string, string> {
  return Object.fromEntries(
    (flyThrough.decorations ?? []).map((d) => [d.element.id, decorationSvg(d, artPrefix(d))]),
  )
}
