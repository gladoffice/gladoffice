// SPDX-License-Identifier: Apache-2.0
// Where the ribbon draws each stop (docs/spec/fly-through.md, 4.1): a strip's and a road's
// stops at their world positions, a model's evenly; a default gap is RIBBON_STEP px.
import { KIND_DEFAULTS, type Track } from '../../fly-through/track'

/** px of a default gap on the ribbon */
export const RIBBON_STEP = 120
/** px before the first marker and after the last still */
const PAD = 20

/** the kind's default gap in world units */
const defaultGap = (track: Track) => {
  const gap = KIND_DEFAULTS[track.kind].gap
  return gap === 'width' ? track.width : gap
}

/** the markers' x (px), the ribbon px per world unit, and the ribbon's whole width */
export function ribbonLayout(track: Track): { xs: number[]; perUnit: number; width: number } {
  const perUnit = RIBBON_STEP / defaultGap(track)
  const xs = track.stops.map((stop, i) =>
    track.kind === 'model' || track.kind === 'space'
      ? PAD + i * RIBBON_STEP
      : PAD + stop.at * perUnit,
  )
  const last = xs[xs.length - 1] ?? PAD
  return { xs, perUnit, width: last + RIBBON_STEP + PAD }
}

/** the gaps a ribbon drag may set: a quarter to ten times the kind's default */
export function gapBounds(track: Track): { min: number; max: number } {
  const gap = defaultGap(track)
  return { min: Math.round(gap / 4), max: gap * 10 }
}
