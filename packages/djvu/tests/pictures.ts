// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures behind the DjVu fixtures, drawn in code so they are ours: text set in a tiny
 * bitmap font defined here, shapes and gradients. tools/make-fixtures.ts encodes them with
 * DjVuLibre's command-line encoders; the tests only read the results.
 */

/* A 5 x 7 bitmap font, one string of 35 cells per character ('#' is ink). */
const FONT: Record<string, string> = {
  A: ' ### #   ##   #######   ##   ##   #',
  B: '#### #   ##   ##### #   ##   ##### ',
  C: ' ### #   ##    #    #    #   # ### ',
  D: '#### #   ##   ##   ##   ##   ##### ',
  E: '######    #    #### #    #    #####',
  G: ' ### #   ##    # ####   ##   # ### ',
  H: '#   ##   ##   #######   ##   ##   #',
  I: ' ###   #    #    #    #    #   ### ',
  J: '  ###   #    #    #    ##   # ##  ',
  L: '#    #    #    #    #    #    #####',
  M: '#   ### # ## # ##   ##   ##   ##   #',
  N: '#   ###  ## # ##  ###   ##   ##   #',
  O: ' ### #   ##   ##   ##   ##   # ### ',
  P: '#### #   ##   ##### #    #    #    ',
  R: '#### #   ##   ##### # #  #  # #   #',
  S: ' ####    #     ###     #    #####  ',
  T: '#####  #    #    #    #    #    #  ',
  U: '#   ##   ##   ##   ##   ##   # ### ',
  V: '#   ##   ##   ##   ##   # # #   #  ',
  W: '#   ##   ##   ## # ## # ## # # # # ',
  Y: '#   ##   # # #   #    #    #    #  ',
  '.': '                         ##   ##   ',
  ',': '                    ##   ##    #   ',
}

/** A bitonal picture: one byte per pixel, 1 for ink, rows top to bottom. */
export interface Bitmap {
  width: number
  height: number
  bits: Uint8Array
}

export function blank(width: number, height: number): Bitmap {
  return { width, height, bits: new Uint8Array(width * height) }
}

/** Sets `text` at (x, y) (top left), each font cell drawn as a `scale` x `scale` square. */
export function drawText(bm: Bitmap, text: string, x: number, y: number, scale: number): void {
  let cx = x
  for (const ch of text) {
    const glyph = FONT[ch.toUpperCase()]
    if (glyph) {
      for (let gy = 0; gy < 7; gy++)
        for (let gx = 0; gx < 5; gx++)
          if (glyph[gy * 5 + gx] === '#') fill(bm, cx + gx * scale, y + gy * scale, scale, scale)
    }
    cx += 6 * scale
  }
}

export function fill(bm: Bitmap, x: number, y: number, w: number, h: number): void {
  for (let yy = Math.max(0, y); yy < Math.min(bm.height, y + h); yy++)
    for (let xx = Math.max(0, x); xx < Math.min(bm.width, x + w); xx++)
      bm.bits[yy * bm.width + xx] = 1
}

export function disc(bm: Bitmap, cx: number, cy: number, r: number): void {
  for (let y = 0; y < bm.height; y++)
    for (let x = 0; x < bm.width; x++)
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) bm.bits[y * bm.width + x] = 1
}

/** Lines of text across the page, the way a scanned page of print looks. */
export function textPage(width: number, height: number, lines: string[], scale: number): Bitmap {
  const bm = blank(width, height)
  lines.forEach((line, i) => drawText(bm, line, 4 + (i % 3), 4 + i * 9 * scale, scale))
  return bm
}

/** A colour picture: RGB bytes, rows top to bottom. */
interface Picture {
  width: number
  height: number
  rgb: Uint8Array
}

/** Diagonal colour gradients with a few hard shapes, so both smooth and sharp detail appear. */
export function colourPicture(width: number, height: number): Picture {
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3
      let r = Math.round((255 * x) / Math.max(1, width - 1))
      let g = Math.round((255 * y) / Math.max(1, height - 1))
      let b = Math.round(128 + 100 * Math.sin((x + y) / 9))
      const dx = x - width / 3
      const dy = y - height / 2
      if (dx * dx + dy * dy < (height / 4) ** 2) [r, g, b] = [220, 40, 40]
      if (x > (width * 2) / 3 && y > height / 5 && y < (height * 3) / 5) [r, g, b] = [30, 30, 160]
      rgb[o] = r
      rgb[o + 1] = g
      rgb[o + 2] = b
    }
  return { width, height, rgb }
}

/**
 * A picture whose strong detail reaches the right and bottom edges: a steep gradient, a
 * checkerboard of 8-pixel squares, and the last column and row inverted, so a wavelet decoder's
 * handling of a partial 32 x 32 block shows at the edges it touches.
 */
export function edgePicture(width: number, height: number): Picture {
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3
      const ramp = Math.round((255 * (x + y)) / Math.max(1, width + height - 2))
      const square = ((x >> 3) + (y >> 3)) & 1 ? 60 : 0
      const flip = x === width - 1 || y === height - 1 ? 255 : 0
      rgb[o] = Math.min(255, ramp + square) ^ flip
      rgb[o + 1] = Math.round((255 * y) / Math.max(1, height - 1))
      rgb[o + 2] = Math.round(128 + 120 * Math.sin((x - y) / 5))
    }
  return { width, height, rgb }
}

/** The same picture in grey (only the red channel is kept). */
export function greyPicture(width: number, height: number): Picture {
  const pic = colourPicture(width, height)
  for (let i = 0; i < pic.rgb.length; i += 3) {
    const v = Math.round((pic.rgb[i]! * 3 + pic.rgb[i + 1]! * 5 + pic.rgb[i + 2]! * 2) / 10)
    pic.rgb[i] = v
    pic.rgb[i + 1] = v
    pic.rgb[i + 2] = v
  }
  return pic
}

export function toPbm(bm: Bitmap): Uint8Array {
  const rowBytes = (bm.width + 7) >> 3
  const head = new TextEncoder().encode(`P4\n${bm.width} ${bm.height}\n`)
  const out = new Uint8Array(head.length + rowBytes * bm.height)
  out.set(head)
  for (let y = 0; y < bm.height; y++)
    for (let x = 0; x < bm.width; x++)
      if (bm.bits[y * bm.width + x]) out[head.length + y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7)
  return out
}

export function toPpm(pic: Picture, grey = false): Uint8Array {
  const head = new TextEncoder().encode(`${grey ? 'P5' : 'P6'}\n${pic.width} ${pic.height}\n255\n`)
  const n = pic.width * pic.height
  const out = new Uint8Array(head.length + (grey ? n : n * 3))
  out.set(head)
  if (grey) for (let i = 0; i < n; i++) out[head.length + i] = pic.rgb[i * 3]!
  else out.set(pic.rgb, head.length)
  return out
}

/** Reads a binary PBM, PGM or PPM (P4, P5, P6) into RGBA. */
export function readNetpbm(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  let at = 0
  const token = (): string => {
    for (;;) {
      while (at < bytes.length && /\s/.test(String.fromCharCode(bytes[at]!))) at++
      if (bytes[at] === 0x23) while (at < bytes.length && bytes[at] !== 0x0a) at++
      else break
    }
    const start = at
    while (at < bytes.length && !/\s/.test(String.fromCharCode(bytes[at]!))) at++
    return String.fromCharCode(...bytes.subarray(start, at))
  }
  const magic = token()
  const width = Number(token())
  const height = Number(token())
  if (magic !== 'P4') token()
  at++
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      if (magic === 'P4') {
        const ink = (bytes[at + y * ((width + 7) >> 3) + (x >> 3)]! >> (7 - (x & 7))) & 1
        rgba.fill(ink ? 0 : 255, o, o + 3)
      } else if (magic === 'P5') rgba.fill(bytes[at + y * width + x]!, o, o + 3)
      else rgba.set(bytes.subarray(at + (y * width + x) * 3, at + (y * width + x) * 3 + 3), o)
      rgba[o + 3] = 255
    }
  return { width, height, rgba }
}

/** One character of the font as a bitmap of 5 x 7 cells of `scale` pixels. */
export function glyph(ch: string, scale: number): Bitmap {
  const bm = blank(5 * scale, 7 * scale)
  drawText(bm, ch, 0, 0, scale)
  return bm
}
