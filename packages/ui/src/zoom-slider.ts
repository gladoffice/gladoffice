// SPDX-License-Identifier: Apache-2.0
// The status bar's zoom slider, like PowerPoint's: the left half runs from the minimum zoom
// to 100 %, the right half from 100 % to the maximum (docs/spec/editors.md, Status bar zoom
// group). Shared by the artboard editors and the PDF editor (svelte/ZoomGroup.svelte).

/** within this share of the track from the centre, the slider snaps to 100 % */
const SNAP = 0.04

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** a zoom's place on the track, 0 (left) to 1 (right) */
export function zoomToPosition(zoom: number, min: number, max: number): number {
  const z = clamp(zoom, min, max)
  return z <= 1 ? (0.5 * (z - min)) / (1 - min) : 0.5 + (0.5 * (z - 1)) / (max - 1)
}

/** the zoom at a place on the track, in whole percents; near the centre, 100 % */
export function positionToZoom(position: number, min: number, max: number): number {
  const p = clamp(position, 0, 1)
  if (Math.abs(p - 0.5) <= SNAP) return 1
  const z = p < 0.5 ? min + (1 - min) * (p / 0.5) : 1 + (max - 1) * ((p - 0.5) / 0.5)
  return Math.round(z * 100) / 100
}
