// SPDX-License-Identifier: Apache-2.0
/**
 * Save As PNG (docs/spec/viewers.md, CAD drawing › Save As): the drawing's extent, its
 * longer side 4096 px, drawn from the same SVG as Save As SVG. Loaded on its Save As.
 */
import type { Drawing } from './parse'
import { drawingToSvg, paddedExtent, type SvgOptions } from './svg'

export const PNG_SIDE = 4096

/** draws an SVG of this size in pixels and returns the PNG's bytes */
export type Rasterize = (svg: string, width: number, height: number) => Promise<Uint8Array>

export function pngSize(drawing: Drawing): { width: number; height: number } {
  const [, , w, h] = paddedExtent(drawing)
  const k = PNG_SIDE / Math.max(w, h)
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

export async function drawingToPng(
  drawing: Drawing,
  options: SvgOptions,
  rasterize: Rasterize = rasterizeSvg,
): Promise<Uint8Array> {
  const { width, height } = pngSize(drawing)
  return rasterize(drawingToSvg(drawing, { ...options, width, height }), width, height)
}

/** the browser's own SVG renderer, through an image and a canvas */
async function rasterizeSvg(svg: string, width: number, height: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D canvas')
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The canvas wrote no PNG')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}
