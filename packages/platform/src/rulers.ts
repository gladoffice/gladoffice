// SPDX-License-Identifier: Apache-2.0
/**
 * Coordinate rulers on a picture for an AI (docs/spec/agent-editors.md, Render, Rulers) and
 * the numbered boxes of `design_check`'s overlay (Design critic). Pure RGBA drawing with a
 * 5×7 digit font, so the app (canvas pixels) and the CLI (pngjs) draw the same picture.
 * Imported as `@gladoffice/platform/rulers`.
 */

/** RGBA pixels, row-major, 4 bytes a pixel */
export interface RgbaImage {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
}

export type Rgb = readonly [number, number, number]

/** digits are drawn this many pixels a font dot */
export const RULER_FONT_SCALE = 2
const GLYPH_W = 5
const GLYPH_H = 7
/** a glyph's advance in font dots */
const ADVANCE = 6
/** labels of neighbouring major ticks stay at least this far apart (picture px) */
const MIN_MAJOR_PX = 70
const MINOR_MIN_PX = 6
const BAND_BG: Rgb = [242, 244, 247]
const INK: Rgb = [52, 64, 84]
const GRID: Rgb = [46, 144, 250]
const WHITE: Rgb = [255, 255, 255]

/** each severity's colour in the overlay */
export const SEVERITY_COLORS: Record<'error' | 'warn' | 'info', Rgb> = {
  error: [217, 45, 32],
  warn: [247, 144, 9],
  info: [46, 144, 250],
}

// 5×7 glyphs, one row a number, the high bit on the left
const GLYPHS: Record<string, number[]> = {
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
}

/** the width of `text` in picture px at `scale` */
export function textWidth(text: string, scale = RULER_FONT_SCALE): number {
  return text.length ? (text.length * ADVANCE - 1) * scale : 0
}

/** the height of a line of digits in picture px at `scale` */
export const textHeight = (scale = RULER_FONT_SCALE) => GLYPH_H * scale

function blend(img: RgbaImage, x: number, y: number, c: Rgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return
  const i = (y * img.width + x) * 4
  const d = img.data
  d[i] = Math.round(d[i]! + (c[0] - d[i]!) * alpha)
  d[i + 1] = Math.round(d[i + 1]! + (c[1] - d[i + 1]!) * alpha)
  d[i + 2] = Math.round(d[i + 2]! + (c[2] - d[i + 2]!) * alpha)
  d[i + 3] = 255
}

/** fills a rectangle (clipped to the picture) */
export function fillRect(
  img: RgbaImage,
  x: number,
  y: number,
  w: number,
  h: number,
  c: Rgb,
  alpha = 1,
): void {
  const x0 = Math.max(0, Math.round(x))
  const y0 = Math.max(0, Math.round(y))
  const x1 = Math.min(img.width, Math.round(x + w))
  const y1 = Math.min(img.height, Math.round(y + h))
  for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) blend(img, px, py, c, alpha)
}

/** the outline of a rectangle, `line` px wide, inside it */
export function strokeRect(
  img: RgbaImage,
  x: number,
  y: number,
  w: number,
  h: number,
  c: Rgb,
  line = 2,
): void {
  const t = Math.max(1, Math.min(line, w / 2, h / 2))
  fillRect(img, x, y, w, t, c)
  fillRect(img, x, y + h - t, w, t, c)
  fillRect(img, x, y + t, t, h - 2 * t, c)
  fillRect(img, x + w - t, y + t, t, h - 2 * t, c)
}

/** digits (and `-` and `.`) with their top left at (x, y); other characters are skipped */
export function drawText(
  img: RgbaImage,
  x: number,
  y: number,
  text: string,
  c: Rgb,
  scale = RULER_FONT_SCALE,
): void {
  let cx = Math.round(x)
  for (const ch of text) {
    const rows = GLYPHS[ch]
    if (rows)
      rows.forEach((bits, row) => {
        for (let col = 0; col < GLYPH_W; col++)
          if (bits & (1 << (GLYPH_W - 1 - col)))
            fillRect(img, cx + col * scale, Math.round(y) + row * scale, scale, scale, c)
      })
    cx += ADVANCE * scale
  }
}

/** The major and minor ruler steps (page units) for `pxPerUnit` picture px a unit. */
export function rulerSteps(
  pxPerUnit: number,
  longest = 0,
): { major: number; minor: number | undefined } {
  const label = textWidth(String(Math.round(longest))) + 8
  const min = Math.max(MIN_MAJOR_PX, label) / Math.max(pxPerUnit, 1e-9)
  let major: number | undefined
  for (let p = 1; major === undefined; p *= 10)
    major = [1, 2, 5].map((m) => m * p).find((step) => step >= min)
  const minor = [major / 5, major / 2].find(
    (step) => Number.isInteger(step) && step * pxPerUnit >= MINOR_MIN_PX,
  )
  return { major, minor }
}

/** The bands the rulers add: `top` rows above the page and `left` columns beside it. */
export function rulerBands(pageWidth: number, pageHeight: number): { top: number; left: number } {
  const digits = String(Math.round(Math.max(pageWidth, pageHeight))).length
  return {
    top: textHeight() + 10,
    left: textWidth('0'.repeat(Math.max(digits, 2))) + 12,
  }
}

export interface RulerOptions {
  /** the page's size in page units (artboard px, PDF points) */
  pageWidth: number
  pageHeight: number
  /** faint lines across the page at the major ticks */
  grid?: boolean | undefined
  /**
   * what the page's bottom left corner is called where y counts up from the bottom, as in a
   * PDF; without it both rulers start at 0 in the top left
   */
  bottomLeft?: { x: number; y: number } | undefined
}

export interface RuledImage extends RgbaImage {
  data: Uint8ClampedArray<ArrayBuffer>
  /** where the page sits in the picture */
  offsetX: number
  offsetY: number
  /** picture px a page unit, across and down: a small picture's sides round apart */
  ratio: number
  ratioY: number
}

/**
 * `page` (the page drawn edge to edge) with rulers along the top and the left: ticks and
 * labels in page units, and optionally a faint grid on the majors.
 */
export function withRulers(page: RgbaImage, opts: RulerOptions): RuledImage {
  const from = opts.bottomLeft ?? { x: 0, y: 0 }
  // the coordinate with the longest label: a PDF's crop can start far from 0, or below it
  const longest = [from.x, from.y, from.x + opts.pageWidth, from.y + opts.pageHeight].reduce(
    (a, b) => (String(Math.round(b)).length > String(Math.round(a)).length ? b : a),
  )
  const bands = rulerBands(opts.pageWidth, opts.pageHeight)
  const top = bands.top
  const left = Math.max(bands.left, textWidth(String(Math.round(longest))) + 12)
  const width = page.width + left
  const height = page.height + top
  const out: RuledImage = {
    data: new Uint8ClampedArray(width * height * 4),
    width,
    height,
    offsetX: left,
    offsetY: top,
    ratio: page.width / Math.max(opts.pageWidth, 1e-9),
    ratioY: page.height / Math.max(opts.pageHeight, 1e-9),
  }
  fillRect(out, 0, 0, width, height, BAND_BG)
  for (let y = 0; y < page.height; y++) {
    const from = y * page.width * 4
    out.data.set(page.data.subarray(from, from + page.width * 4), ((y + top) * width + left) * 4)
  }
  const { ratio, ratioY } = out
  const { major, minor } = rulerSteps(ratio, longest)
  const ticks = (start: number, length: number, step: number) => {
    const out: number[] = []
    for (let v = Math.ceil(start / step) * step; v <= start + length + 1e-9; v += step) out.push(v)
    return out
  }
  const xOf = (v: number) => left + (v - from.x) * ratio
  const yOf = (v: number) => top + (opts.bottomLeft ? from.y + opts.pageHeight - v : v) * ratioY
  // the band edges
  fillRect(out, left - 1, 0, 1, height, INK, 0.35)
  fillRect(out, 0, top - 1, width, 1, INK, 0.35)
  if (minor) {
    for (const v of ticks(from.x, opts.pageWidth, minor))
      fillRect(out, xOf(v), top - 4, 1, 4, INK, 0.7)
    for (const v of ticks(from.y, opts.pageHeight, minor))
      fillRect(out, left - 4, yOf(v), 4, 1, INK, 0.7)
  }
  for (const v of ticks(from.x, opts.pageWidth, major)) {
    const x = xOf(v)
    fillRect(out, x, top - 9, 1, 9, INK)
    const label = String(Math.round(v))
    // the last label stays inside the picture
    const lx = Math.min(x + 3, width - textWidth(label) - 1)
    drawText(out, lx, 3, label, INK)
    if (opts.grid && v > from.x) fillRect(out, x, top, 1, page.height, GRID, 0.28)
  }
  for (const v of ticks(from.y, opts.pageHeight, major)) {
    const y = yOf(v)
    fillRect(out, left - 9, y, 9, 1, INK)
    const label = String(Math.round(v))
    const ly = Math.min(y + 3, height - textHeight() - 1)
    drawText(out, left - 4 - textWidth(label), ly, label, INK)
    if (opts.grid && v > from.y) fillRect(out, left, y, page.width, 1, GRID, 0.28)
  }
  return out
}

export interface IssueMark {
  /** the number shown in the tag */
  n: number
  /** page units */
  box: readonly [number, number, number, number]
  severity: keyof typeof SEVERITY_COLORS
}

/** Boxes each finding on a ruled page and tags it with its number, in its severity's colour. */
export function markIssues(img: RuledImage, marks: readonly IssueMark[]): void {
  const line = Math.max(2, Math.round(Math.min(img.width, img.height) / 400))
  const tags: [number, number, number, number][] = []
  // the largest first, so a small box's tag lands on top
  const order = [...marks].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])
  for (const m of order) {
    const c = SEVERITY_COLORS[m.severity]
    const x = img.offsetX + m.box[0] * img.ratio
    const y = img.offsetY + m.box[1] * img.ratioY
    const w = Math.max(line * 3, m.box[2] * img.ratio)
    const h = Math.max(line * 3, m.box[3] * img.ratioY)
    strokeRect(img, x, y, w, h, c, line)
    const label = String(m.n)
    const tw = textWidth(label) + 6
    const th = textHeight() + 6
    let tx = Math.min(Math.max(img.offsetX, x), img.width - tw)
    let ty = Math.min(Math.max(img.offsetY, y - th), img.height - th)
    // step past tags already placed
    for (let guard = 0; guard < 20; guard++) {
      const hit = tags.find(
        ([ax, ay, aw, ah]) => tx < ax + aw && ax < tx + tw && ty < ay + ah && ay < ty + th,
      )
      if (!hit) break
      tx = hit[0] + hit[2] + 2
      if (tx + tw > img.width) {
        tx = Math.max(img.offsetX, x)
        ty = Math.min(ty + th + 2, img.height - th)
      }
    }
    tags.push([tx, ty, tw, th])
    fillRect(img, tx, ty, tw, th, c)
    drawText(img, tx + 3, ty + 3, label, WHITE)
  }
}
