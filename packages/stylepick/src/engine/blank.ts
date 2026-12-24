// SPDX-License-Identifier: Apache-2.0
/**
 * A new blank document in a whole style (docs/spec/stylepick.md 5.8.13): the style site's
 * Start blank. The page gets places for the style's ornaments, then `applyStyle` writes the
 * style into it: the ground, the texture, the ornaments, the placeholders' fonts and colours,
 * the design record, the colour scheme and a deck's theme.
 */
import type {
  ArtboardDocument,
  CanvasElement,
  OrnamentKind,
  Page,
} from '@gladoffice/artboard/model'
import { sampleId } from '@gladoffice/artboard/utils/sample'
import version from '../../data/items/version.json'
import type { Item } from '../items/types'
import { applyStyle } from './apply'
import type { ResolvedStyle } from './types'

// a style's bucket of option ids, read before `styleBlank`
export { stylePath } from './paths'

/** each style item's option id, as the static `style/<NN>.json` buckets hold them */
export type StyleOptionIds = Record<Item, string>

/** The ornament kinds a blank page takes, in order of preference: the first the style has. */
const BLANK_ORNAMENTS: OrnamentKind[] = ['corner', 'frame', 'edge', 'divider']

const aspectOf = (piece: unknown) =>
  piece && typeof piece === 'object' && 'aspect' in piece ? Number(piece.aspect) || 1 : 1

/** An empty box the engine fills with the style's piece of `kind` (5.8.6). */
const slot = (name: string, kind: OrnamentKind, x: number, y: number, w: number, h: number) => {
  const el = {
    id: '',
    type: 'shape',
    shapeId: 'rect',
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(w)),
    height: Math.max(1, Math.round(h)),
    rotation: 0,
    opacity: 1,
    fill: 'transparent',
    strokeWidth: 0,
    deco: 'ornament',
    ornamentKind: kind,
  } as CanvasElement
  return { ...el, id: sampleId(el, name) }
}

/**
 * The ornament boxes of a blank page for the first kind of `BLANK_ORNAMENTS` the style has:
 * four corners, a frame inset from the edges, an edge band at the top and the bottom, or a
 * divider under the title (or at two thirds of the page without one).
 */
export function ornamentSlots(
  page: Page,
  doc: Pick<ArtboardDocument, 'width' | 'height'>,
  pieces: ResolvedStyle['values']['ornaments']['pieces'],
): CanvasElement[] {
  const w = doc.width
  const h = page.height ?? doc.height
  const short = Math.min(w, h)
  const margin = short * 0.04
  const kind = BLANK_ORNAMENTS.find((k) => pieces[k])
  if (!kind) return []
  const aspect = aspectOf(pieces[kind])
  const id = (i: number) => `${page.id}-ornament-${kind}-${i}`
  if (kind === 'corner') {
    const cw = short * 0.16
    const ch = cw / aspect
    return [
      [margin, margin],
      [w - margin - cw, margin],
      [margin, h - margin - ch],
      [w - margin - cw, h - margin - ch],
    ].map(([x, y], i) => slot(id(i), kind, x!, y!, cw, ch))
  }
  if (kind === 'frame') return [slot(id(0), kind, margin, margin, w - 2 * margin, h - 2 * margin)]
  if (kind === 'edge') {
    const band = Math.max(8, short * 0.035)
    return [slot(id(0), kind, 0, margin, w, band), slot(id(1), kind, 0, h - margin - band, w, band)]
  }
  const dw = Math.min(w * 0.3, short * 0.5)
  const dh = dw / aspect
  const title = page.elements.find((el) => el.type === 'text' && el.placeholder === 'title')
  const y = title ? title.y + title.height + short * 0.02 : h * (2 / 3)
  return [slot(id(0), kind, (w - dw) / 2, y, dw, dh)]
}

/**
 * The blank document `input` dressed in the style whose options are `items` with their
 * `values`: each page gets its ornament boxes under its other elements, then `applyStyle`
 * writes the whole style, texture and ornaments included.
 */
export function styleBlank(
  input: ArtboardDocument,
  id: string,
  items: StyleOptionIds,
  values: ResolvedStyle['values'],
): { doc: ArtboardDocument; refit: string[]; reicon: string[] } {
  const style: ResolvedStyle = { id, name: { en: id }, version: version.version, items, values }
  const doc = structuredClone(input)
  for (const page of doc.pages)
    page.elements = [...ornamentSlots(page, doc, values.ornaments.pieces), ...page.elements]
  return applyStyle(doc, style)
}
