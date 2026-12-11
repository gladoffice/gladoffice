// SPDX-License-Identifier: Apache-2.0
// Framing a clip (docs/spec/video.md, 11, Framing a clip): a video's fit, crop and filters,
// the picture's own numbers, as one CSS rule for the editor, the preview, the web exports
// and `render`; the MP4 export's canvas draws the same numbers (export/video/draw.ts).
// Pure, no DOM.
import { NEUTRAL_FILTERS, type ImageFilters, type MediaElement } from '../types'
import { imageFilterCss } from '../utils/image-filters'

type Framing = Partial<Pick<MediaElement, 'fit' | 'cropX' | 'cropY' | 'cropScale' | 'filters'>>

/** the frame's zoom and where it sits in its box (0.5 centred), as the export draws it */
export function mediaCrop(el: Framing): { scale: number; x: number; y: number } {
  return { scale: el.cropScale ?? 1, x: el.cropX ?? 0.5, y: el.cropY ?? 0.5 }
}

/** the CSS of a video's frame (its `<video>`, poster or drawn canvas); filling its box */
export function mediaFrameCss(el: Framing): string {
  const parts = [`object-fit:${el.fit ?? 'contain'}`]
  const crop = mediaCrop(el)
  const at = `${crop.x * 100}% ${crop.y * 100}%`
  if (crop.x !== 0.5 || crop.y !== 0.5) parts.push(`object-position:${at}`)
  // a zoom about the same point keeps that point of the frame where object-position put it
  if (crop.scale !== 1) parts.push(`transform:scale(${crop.scale});transform-origin:${at}`)
  const filter = el.filters ? imageFilterCss(el.filters) : ''
  if (filter) parts.push(`filter:${filter}`)
  return parts.join(';')
}

const FILTER_KEYS = Object.keys(NEUTRAL_FILTERS) as (keyof ImageFilters)[]
const inUnit = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1

/** a video's crop and filters from a file: each only in range, neutral filters left out */
export function sanitizeMediaFrame(el: Record<string, unknown>): void {
  if (!(typeof el.cropScale === 'number' && el.cropScale >= 1 && el.cropScale <= 10))
    delete el.cropScale
  if (!inUnit(el.cropX)) delete el.cropX
  if (!inUnit(el.cropY)) delete el.cropY
  const raw = el.filters as Record<string, unknown> | undefined
  delete el.filters
  if (!raw || typeof raw !== 'object') return
  const clean = { ...NEUTRAL_FILTERS }
  for (const k of FILTER_KEYS) {
    const v = raw[k]
    if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v
  }
  if (imageFilterCss(clean)) el.filters = clean
}
