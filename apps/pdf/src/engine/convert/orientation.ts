// SPDX-License-Identifier: Apache-2.0
/**
 * A JPEG's EXIF orientation (docs/spec/conversions.md, 8. PDF): a JPEG goes into a PDF as
 * it is, and PDF viewers ignore EXIF, so the page turns or mirrors the picture itself.
 */

/** The Orientation tag (0x0112) in IFD0 of the JPEG's EXIF, 1 to 8; 1 when there is none. */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 2;
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]!;
    if (marker === 0xda || marker === 0xd9) break; // the picture data: no EXIF after it
    const len = view.getUint16(i + 2);
    // APP1 starting "Exif\0\0"
    if (
      marker === 0xe1 &&
      len >= 16 &&
      view.getUint32(i + 4) === 0x45786966 &&
      view.getUint16(i + 8) === 0
    ) {
      const tiff = i + 10;
      const end = Math.min(bytes.length, i + 2 + len);
      const order = view.getUint16(tiff);
      if (order !== 0x4949 && order !== 0x4d4d) return 1;
      const le = order === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, le);
      if (ifd + 2 > end) return 1;
      const count = view.getUint16(ifd, le);
      for (let k = 0; k < count; k++) {
        const entry = ifd + 2 + k * 12;
        if (entry + 12 > end) break;
        if (view.getUint16(entry, le) !== 0x0112) continue;
        const value = view.getUint16(entry + 8, le);
        return value >= 1 && value <= 8 ? value : 1;
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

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
