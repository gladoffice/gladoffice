// SPDX-License-Identifier: Apache-2.0
/**
 * Pixel art is placed at whole multiples of its pixel grid, so every art pixel stays square
 * (docs/spec/svg-asset-library.md, 15; docs/spec/editors/design-styles.md, Pixel-art
 * pictures): the same rule for a pixel SVG asset and a pixel-art picture.
 */

/** page px per art pixel where a pixel asset or picture goes on its own */
export const PIXEL_ZOOM = 4

/**
 * The whole scale a `grid` of art pixels is placed at: 4×, or into a box the largest whole
 * multiple that fits it, at least 1×.
 */
export function pixelScale(
  grid: { width: number; height: number },
  box?: { width: number; height: number },
): number {
  if (!box) return PIXEL_ZOOM
  return Math.max(1, Math.floor(Math.min(box.width / grid.width, box.height / grid.height)))
}
