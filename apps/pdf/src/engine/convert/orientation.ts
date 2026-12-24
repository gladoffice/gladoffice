// SPDX-License-Identifier: Apache-2.0
/**
 * A JPEG's EXIF orientation (docs/spec/conversions.md, 8. PDF): a JPEG goes into a PDF as
 * it is, and PDF viewers ignore EXIF, so the page turns or mirrors the picture itself.
 */

/** Orientations 5 to 8 swap the picture's width and height. */
export const swapsSides = (orientation: number): boolean => orientation >= 5 && orientation <= 8;

/**
 * Where the stored picture's corners go when it is seen: (s, t) across and down the stored
 * picture, (X, Y) across and down the picture as seen, all from 0 to 1.
 * X = xs·s + xt·t + x0, Y = ys·s + yt·t + y0.
 */
const SEEN: Record<number, [number, number, number, number, number, number]> = {
  1: [1, 0, 0, 0, 1, 0],
  2: [-1, 0, 1, 0, 1, 0], // mirrored left to right
  3: [-1, 0, 1, 0, -1, 1], // turned 180°
  4: [1, 0, 0, 0, -1, 1], // mirrored top to bottom
  5: [0, 1, 0, 1, 0, 0], // transposed
  6: [0, -1, 1, 1, 0, 0], // turned 90° clockwise
  7: [0, -1, 1, -1, 0, 1], // transversed
  8: [0, 1, 0, -1, 0, 1], // turned 90° anticlockwise
};

/**
 * The PDF matrix (a b c d e f) that draws a stored picture upright into the box (x, y, w, h)
 * of its seen size. The PDF image space has the stored picture's left edge at u = 0 and
 * its top row at v = 1.
 */
export function orientationMatrix(
  orientation: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number, number, number, number] {
  const [xs, xt, x0, ys, yt, y0] = SEEN[orientation] ?? SEEN[1]!;
  // s = u, t = 1 − v; page x = x + w·X, page y = y + h·(1 − Y)
  return [w * xs, -h * ys, -w * xt, h * yt, x + w * (x0 + xt), y + h - h * (y0 + yt)];
}
