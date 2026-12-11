// SPDX-License-Identifier: Apache-2.0
// A map's fit, font, value colours and label places (docs/spec/map-element.md, 3 and 7).
import { HOSTED } from '@gladoffice/fonts/hosted'
import type { PlaceTable } from '@gladoffice/geo'
import type { ArtboardDocument, MapColorKey } from '../types'
import { themeOf } from '../utils/theme'
import { contrastRatio, mixColors } from '../utils/color'
import { MOTION_LIMITS } from '../video/motion-limits'

interface Bounds {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** the bounds widened to `aspect` (width over height), centred: the box never changes */
export function fitBounds<B extends Bounds>(b: B, aspect: number): B {
  const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]
  let hw = (b.x1 - b.x0) / 2
  let hh = (b.y1 - b.y0) / 2
  if (hw / hh < aspect) hw = hh * aspect
  else hh = hw / aspect
  return { ...b, x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh }
}

/** the default text font, which every build serves */
const SHIPPED_SANS = 'Inter'

/** the theme's minor font when we serve it or the document embeds it, else Inter */
export function mapFont(doc: Pick<ArtboardDocument, 'theme' | 'fonts'>): string {
  const minor = themeOf(doc).fonts.minor
  return HOSTED[minor] || doc.fonts?.files?.some((f) => f.family === minor) ? minor : SHIPPED_SANS
}

/** a value step's least contrast against the water and the land */
const MIN_STEP_CONTRAST = 1.25

/** `k` step colours, lowest first, the lowest lightened only as far as it still stands out */
export function stepColors(colors: Record<MapColorKey, string>, k: number): string[] {
  if (k === 1) return [colors.highlight]
  let top = 0.8
  const low = (t: number) => mixColors(colors.highlight, colors.land, t)
  while (
    top > 0 &&
    Math.min(contrastRatio(low(top), colors.water), contrastRatio(low(top), colors.land)) <
      MIN_STEP_CONTRAST
  )
    top = Math.round((top - 0.05) * 100) / 100
  return Array.from({ length: k }, (_, i) => low(Math.max(0, top) * (1 - i / (k - 1))))
}

/** px: the legend's smallest text in a video, the motion checker's label size at this frame */
export const videoTextFloor = (
  doc: Partial<Pick<ArtboardDocument, 'kind' | 'width' | 'height'>>,
) =>
  doc.kind === 'video' && doc.width && doc.height
    ? Math.ceil((MOTION_LIMITS.textLabel * Math.min(doc.width, doc.height)) / 1080)
    : 0

type Rect = [number, number, number, number]
const hits = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

/** a place's rank: its row in the places data (most populous first), else after them all */
function rankOf(table: PlaceTable | undefined, p: { name: string; lat: number; lon: number }) {
  const at =
    table?.rows.findIndex(
      ([name, ascii, , lat, lon]) =>
        (name === p.name || ascii === p.name) &&
        Math.abs(lat / table.q - p.lat) < 0.2 &&
        Math.abs(lon / table.q - p.lon) < 0.2,
    ) ?? -1
  return at < 0 ? Infinity : at
}

/**
 * Each place's label box, or undefined where no place beside its marker is free: right,
 * left, above, below; the larger city first, then the list's order; inside the box first.
 */
export function placeLabels(
  places: { name: string; lat: number; lon: number; at: number[]; w: number; h: number }[],
  radius: number,
  box: { w: number; h: number },
  table?: PlaceTable,
): ({ x: number; y: number } | undefined)[] {
  const markers = places.map(({ at: [x = 0, y = 0] }): Rect => [
    x - radius,
    y - radius,
    x + radius,
    y + radius,
  ])
  const taken: Rect[] = []
  const out: ({ x: number; y: number } | undefined)[] = places.map(() => undefined)
  const order = places
    .map((p, i) => ({ i, rank: rankOf(table, p) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
  for (const { i } of order) {
    const { at, w, h } = places[i]!
    const [cx = 0, cy = 0] = at
    const gap = radius * 1.6
    const tries: [number, number][] = [
      [cx + gap, cy - h / 2],
      [cx - gap - w, cy - h / 2],
      [cx - w / 2, cy - radius - h],
      [cx - w / 2, cy + radius],
    ]
    const free = tries
      .map(([x, y]): Rect => [x, y, x + w, y + h])
      .filter(
        (r) => !taken.some((t) => hits(r, t)) && !markers.some((m, j) => j !== i && hits(r, m)),
      )
    const pick =
      free.find((r) => r[0] >= 0 && r[1] >= 0 && r[2] <= box.w && r[3] <= box.h) ?? free[0]
    if (!pick) continue
    taken.push(pick)
    out[i] = { x: pick[0], y: pick[1] }
  }
  return out
}
