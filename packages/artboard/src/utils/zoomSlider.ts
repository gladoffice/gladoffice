// SPDX-License-Identifier: Apache-2.0
// The status bar's zoom slider, like PowerPoint's: the left half runs from the minimum zoom
// to 100 %, the right half from 100 % to the maximum (docs/spec/editors.md, Status bar zoom
// group).
import { MAX_ZOOM, MIN_ZOOM } from '../store/editorStore.svelte'
import { clamp } from './geometry'

/** within this share of the track from the centre, the slider snaps to 100 % */
const SNAP = 0.04

/** a zoom's place on the track, 0 (left) to 1 (right) */
export function zoomToPosition(zoom: number): number {
  const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
  return z <= 1 ? (0.5 * (z - MIN_ZOOM)) / (1 - MIN_ZOOM) : 0.5 + (0.5 * (z - 1)) / (MAX_ZOOM - 1)
}

/** the zoom at a place on the track, in whole percents; near the centre, 100 % */
export function positionToZoom(position: number): number {
  const p = clamp(position, 0, 1)
  if (Math.abs(p - 0.5) <= SNAP) return 1
  const z = p < 0.5 ? MIN_ZOOM + (1 - MIN_ZOOM) * (p / 0.5) : 1 + (MAX_ZOOM - 1) * ((p - 0.5) / 0.5)
  return Math.round(z * 100) / 100
}
