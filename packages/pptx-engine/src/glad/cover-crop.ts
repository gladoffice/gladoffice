// SPDX-License-Identifier: Apache-2.0

/**
 * Fill's crop (docs/spec/editors/design-slides-more.md, Format Background): the share of the
 * picture (`size`, its pixels) cut from each side, in OOXML's 1/1000 %, so that the rest has
 * the box's aspect and keeps the picture's centre; a stretched `a:srcRect` with it covers the
 * box. Only the sides that are cut are named.
 */
export function coverCrop(
  size: { w: number; h: number },
  boxW: number,
  boxH: number,
): { l?: number; t?: number; r?: number; b?: number } {
  const box = boxW / Math.max(boxH, 1e-9)
  const picture = size.w / Math.max(size.h, 1e-9)
  // the share of the width (a wider picture) or of the height (a taller one) that is cut
  const cut = Math.round(((1 - Math.min(box, picture) / Math.max(box, picture)) / 2) * 100000)
  if (cut <= 0) return {}
  return picture > box ? { l: cut, r: cut } : { t: cut, b: cut }
}
