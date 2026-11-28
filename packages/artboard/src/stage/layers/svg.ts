// SPDX-License-Identifier: Apache-2.0
// The background layers written as SVG (docs/spec/slides-stage.md, 11.3): one group per
// layer with its 2D matrix, pictures through the strip's piece markup. Strings only, so the
// stills are made without a canvas (in Node too).
import { escapeMarkup } from '@gladoffice/platform/escape'
import { pieceMarkup, type StripIds } from '../strip/render'
import type { Mat, PlacedLayer } from './place'

const n = (v: number) => String(Math.round(v * 100) / 100)
const m4 = (v: number) => String(Math.round(v * 1e5) / 1e5)

export const matrixAttr = (m: Mat) => `matrix(${m.map(m4).join(' ')})`

/** a layer's content in its own coordinates */
export function layerContent(placed: PlacedLayer, ids: StripIds, height: number): string {
  if (placed.fill) {
    const { colors, box } = placed.fill
    const id = `${ids.prefix}lg${placed.index}`
    const stops = colors
      .map(
        (c, i) =>
          `<stop offset="${n(colors.length > 1 ? i / (colors.length - 1) : 0)}" stop-color="${escapeMarkup(c)}"/>`,
      )
      .join('')
    const opacity =
      placed.layer.opacity !== undefined ? ` opacity="${n(placed.layer.opacity)}"` : ''
    return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${n(height)}">${stops}</linearGradient></defs><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="url(#${id})"${opacity}/>`
  }
  return placed.pieces.map((p) => pieceMarkup(p, ids)).join('')
}

/** the layers (behind or in front of the content) as groups with their matrices */
export function layersMarkup(
  placed: readonly PlacedLayer[],
  mats: readonly Mat[],
  ids: StripIds,
  height: number,
  front: boolean,
): string {
  return placed
    .map((p, i) =>
      p.front === front
        ? `<g data-back-layer="${p.index}" transform="${matrixAttr(mats[i]!)}">${layerContent(p, ids, height)}</g>`
        : '',
    )
    .join('')
}
