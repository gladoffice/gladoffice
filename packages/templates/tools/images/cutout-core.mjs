// SPDX-License-Identifier: MIT
/**
 * Cut-outs (IMAGES.md, Cut-outs): the pure parts of tools/images/cutout.mjs. The object's
 * box from an alpha plane, the trim around it, where the object shows in a template
 * element, and the manifest record of the new picture.
 */

/** the rembg models a cut-out may use (IMAGES.md, Cut-outs); the first is the default */
export const CUTOUT_MODELS = ['birefnet-general', 'birefnet-general-lite', 'isnet-general-use']

/** the `--model` argument checked against CUTOUT_MODELS (undefined: the default) */
export function cutoutModel(arg) {
  if (arg === undefined) return CUTOUT_MODELS[0]
  const list = CUTOUT_MODELS.join(', ')
  if (typeof arg !== 'string') throw new Error(`--model needs one of: ${list}`)
  if (!CUTOUT_MODELS.includes(arg))
    throw new Error(`unknown cut-out model "${arg}"; use one of: ${list}`)
  return arg
}

/** the bounds of the pixels with alpha ≥ threshold, or null when there are none */
export function alphaBox(alpha, width, height, threshold = 32) {
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (alpha[row + x] < threshold) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

/** the share of pixels that are opaque (alpha ≥ 128) */
export function alphaCoverage(alpha) {
  let n = 0
  for (const a of alpha) if (a >= 128) n++
  return alpha.length ? n / alpha.length : 0
}

/** the box grown by margin × the picture's longer side, kept inside the picture */
export function trimBox(box, margin, width, height) {
  const m = Math.round(margin * Math.max(width, height))
  const x = Math.max(0, box.x - m)
  const y = Math.max(0, box.y - m)
  const right = Math.min(width, box.x + box.width + m)
  const bottom = Math.min(height, box.y + box.height + m)
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * Where a box of the picture (its pixels; the picture imgW × imgH) shows on the page in
 * an image element: the cover crop of the renderer (artboard utils/crop.ts).
 */
export function placeObject(el, box, imgW, imgH) {
  const aspect = el.naturalAspect || imgW / imgH
  const scale = el.cropScale ?? 1
  let w
  let h
  if (aspect > el.width / el.height) {
    h = el.height * scale
    w = h * aspect
  } else {
    w = el.width * scale
    h = w / aspect
  }
  const left = -(w - el.width) * (el.cropX ?? 0.5)
  const top = -(h - el.height) * (el.cropY ?? 0.5)
  const k = w / imgW
  const r = (v) => Math.round(v * 100) / 100
  return {
    x: r(el.x + left + box.x * k),
    y: r(el.y + top + box.y * k),
    width: r(box.width * k),
    height: r(box.height * (h / imgH)),
  }
}

/**
 * The record's generator: rembg's version and the steps (the model cutout.py ran, or the
 * picture's own transparency; open, smooth, fade). `run` is cutout.py's line for the picture.
 */
export function cutoutGenerator(
  run,
  { open, smooth, fade } = /** @type {{ open?: unknown, smooth?: unknown, fade?: unknown }} */ ({}),
) {
  const steps = [
    run.model === 'existing alpha' ? "the picture's own transparency" : run.model,
    Number(open) ? `open ${open}` : '',
    Number(smooth) ? `smooth ${smooth}` : '',
    fade ? `fade ${fade}` : '',
  ].filter(Boolean)
  return `rembg ${run.rembg} cut-out: ${steps.join(', ')}`
}

/**
 * The manifest record of a cut-out: the original's provenance, the method and the box.
 * @param {string} originalName
 * @param {Record<string, any>} original its manifest record
 * @param {{ generator: string, box: { x: number, y: number, width: number, height: number }, createdAt: string, description?: string }} options
 */
export function cutoutRecord(originalName, original, { generator, box, createdAt, description }) {
  const record = {
    kind: original.kind,
    method: 'cutout',
    derivedFrom: originalName,
    cutoutBox: { x: box.x, y: box.y, width: box.width, height: box.height },
    generator,
    author: original.author,
    license: original.license,
    createdAt,
  }
  if (original.prompt) record.prompt = original.prompt
  // a cut-out is made as its original was (IMAGES.md §12, medium)
  if (original.medium) record.medium = original.medium
  if (description ?? original.description) record.description = description ?? original.description
  return record
}

/* ---- cut-out candidates (tools/images/cutout-candidates.mjs, report only) ---- */

/**
 * Library subjects of scenes (places, views, people): near-ground leaves them out, and the
 * bulk fix keeps their circles (the shaped crop is the design). These groups held 8 of the
 * 10 false near-ground hits in the 40-page precision check (2026-10-21).
 */
export const SCENE_SUBJECTS =
  /^(city|people)\/|^nature\/(sea-coast|countryside|mountains-water|sky-weather)|^sport\/outdoors|^business\/industry/

/** the part of the picture an element shows, as fractions of the picture (cover crop) */
export function visibleRegion(el) {
  const aspect = el.naturalAspect || el.width / el.height || 1
  const scale = el.cropScale ?? 1
  let w
  let h
  if (aspect > el.width / el.height) {
    h = el.height * scale
    w = h * aspect
  } else {
    w = el.width * scale
    h = w / aspect
  }
  const left = (w - el.width) * (el.cropX ?? 0.5)
  const top = (h - el.height) * (el.cropY ?? 0.5)
  const r = (v) => Math.round(v * 10000) / 10000
  return {
    x0: r(left / w),
    y0: r(top / h),
    x1: r((left + el.width) / w),
    y1: r((top + el.height) / h),
  }
}

/** the sides of a box that lie inside the page (more than 2 px from its edge) */
export function innerSides(box, pageW, pageH) {
  const out = []
  if (box.y > 2) out.push('top')
  if (box.x + box.width < pageW - 2) out.push('right')
  if (box.y + box.height < pageH - 2) out.push('bottom')
  if (box.x > 2) out.push('left')
  return out
}

const HEX = /^#([0-9a-f]{6})$/i
const isSolid = (fill) => typeof fill === 'string' && HEX.test(fill)

/**
 * The colour seen at a point behind a picture: the topmost of the elements below it
 * (page coordinates, bottom first) that covers the point, when that is an opaque plain
 * rectangle or ellipse with a solid fill; null when it is anything else (a picture, a
 * gradient, a see-through shape). With nothing there, the page background when solid.
 */
export function groundAt(x, y, below, background) {
  for (let i = below.length - 1; i >= 0; i--) {
    const e = below[i]
    if (x < e.x || x > e.x + e.width || y < e.y || y > e.y + e.height) continue
    if (e.type === 'text' || e.type === 'line') continue
    if (e.type !== 'shape' || (e.opacity ?? 1) < 0.95 || e.rotation) return null
    if (e.shapeId === 'ellipse' || e.shapeId === 'circle') {
      const dx = (x - e.x - e.width / 2) / (e.width / 2)
      const dy = (y - e.y - e.height / 2) / (e.height / 2)
      if (dx * dx + dy * dy > 1) continue
    } else if (e.shapeId !== 'rect') return null
    return isSolid(e.fill) ? e.fill : null
  }
  return isSolid(background) ? background : null
}

/** sRGB hex → CIE L*a*b* (D65) */
export function hexToLab(hex) {
  const n = Number.parseInt(hex.slice(1), 16)
  const lin = (c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/** CIE76 colour distance */
export function deltaE(a, b) {
  return Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100) / 100
}

/** a circle or ellipse shape below a picture with nearly its box (each side within 8 %) */
export function framedBy(el, below) {
  const near = (a, b, size) => Math.abs(a - b) <= 0.08 * size
  return below.findLast(
    (e) =>
      e.type === 'shape' &&
      (e.shapeId === 'circle' || e.shapeId === 'ellipse') &&
      near(e.x, el.x, el.width) &&
      near(e.y, el.y, el.height) &&
      near(e.x + e.width, el.x + el.width, el.width) &&
      near(e.y + e.height, el.y + el.height, el.height),
  )
}

/**
 * The part of a picture's box that shows: the box within the page, less the opaque plain
 * rectangles above it that cover its whole width from its top or bottom (or its whole
 * height from a side). `bands` names the fill that now borders each side so cut.
 */
export function visibleWindow(el, above, pageW, pageH) {
  let x0 = Math.max(0, el.x)
  let y0 = Math.max(0, el.y)
  let x1 = Math.min(pageW, el.x + el.width)
  let y1 = Math.min(pageH, el.y + el.height)
  const bands = {}
  for (let pass = 0; pass < 2; pass++)
    for (const s of above) {
      if (s.type !== 'shape' || s.shapeId !== 'rect' || s.rotation || (s.opacity ?? 1) < 0.95)
        continue
      if (!isSolid(s.fill)) continue
      const sx1 = s.x + s.width
      const sy1 = s.y + s.height
      if (s.x <= x0 + 1 && sx1 >= x1 - 1) {
        if (s.y <= y0 + 1 && sy1 > y0) [y0, bands.top] = [sy1, s.fill]
        else if (sy1 >= y1 - 1 && s.y < y1) [y1, bands.bottom] = [s.y, s.fill]
      } else if (s.y <= y0 + 1 && sy1 >= y1 - 1) {
        if (s.x <= x0 + 1 && sx1 > x0) [x0, bands.left] = [sx1, s.fill]
        else if (sx1 >= x1 - 1 && s.x < x1) [x1, bands.right] = [s.x, s.fill]
      }
    }
  if (x1 - x0 < 1 || y1 - y0 < 1) return null
  return { box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, bands }
}

/** the part of the picture (fractions) under a box of the page inside the element */
export function regionUnder(el, box) {
  const r = visibleRegion(el)
  const fx = (r.x1 - r.x0) / el.width
  const fy = (r.y1 - r.y0) / el.height
  const q = (v) => Math.round(v * 10000) / 10000
  return {
    x0: q(r.x0 + (box.x - el.x) * fx),
    y0: q(r.y0 + (box.y - el.y) * fy),
    x1: q(r.x0 + (box.x + box.width - el.x) * fx),
    y1: q(r.y0 + (box.y + box.height - el.y) * fy),
  }
}
