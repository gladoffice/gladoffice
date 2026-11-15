// SPDX-License-Identifier: MIT
/**
 * What the picture library measures from a picture's pixels (IMAGES.md, Picture library
 * records): its main colours, where text can sit and whether it is a cut-out. Pure, no
 * Node or DOM APIs: the builder hands in the RGBA pixels of the picture drawn small
 * (`MEASURE_SIDE` on its longest side), the tests hand in fixture images.
 */

/** The longest side, in pixels, a picture is drawn at to be measured. */
export const MEASURE_SIDE = 96

/** Bumped when a measurement changes: every record is measured again. */
export const MEASURE_VERSION = 1

/** Where text can sit on a picture. */
export const TEXT_SIDES = Object.freeze(['left', 'right', 'top', 'bottom', 'center', 'any', 'none'])

// the bands text would take on each side, as shares of the width or height
const BAND = { left: 0.4, right: 0.4, top: 0.35, bottom: 0.35 }
const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
/** a band is calm when its detail (mean gradient, L* on 0–255) is at most this… */
const CALM = 14
/** …and at most this share of the opposite band's */
const CALMER = 0.55
/** a band this quiet is calm whatever the rest of the picture does */
const QUIET = 5
/** the side the prompt asks to keep calm is taken up to this detail… */
const HINT_CALM = 20
/** …and this share of the opposite band's */
const HINT_CALMER = 0.8
/** left and right win over a calmer top or bottom up to this factor: text runs in columns */
const COLUMN_BIAS = 1.25
/** a picture is a cut-out when this share of it is transparent */
const CUTOUT_SHARE = 0.08

const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)))
const hex = ([r, g, b]) =>
  `#${[r, g, b].map((v) => clamp8(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase()

/** sRGB 0–255 → CIE L*a*b* (D65) */
export function toLab(r, g, b) {
  const lin = (v) => {
    v /= 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const R = lin(r)
  const G = lin(g)
  const B = lin(b)
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047)
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B)
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/**
 * The main colours of a picture, most area first: a weighted k-means in L*a*b* over a
 * 4-bit-per-channel histogram of its opaque pixels, started from the heaviest bin and then
 * the bins farthest from the centres so far, 16 rounds. Deterministic. At most `k`.
 * @param {Uint8Array | Uint8ClampedArray} rgba
 * @returns {string[]} `#RRGGBB`
 */
export function paletteOf(rgba, k = 5) {
  const bins = new Map()
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    const key = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4)
    let bin = bins.get(key)
    if (!bin) bins.set(key, (bin = { n: 0, r: 0, g: 0, b: 0 }))
    bin.n++
    bin.r += rgba[i]
    bin.g += rgba[i + 1]
    bin.b += rgba[i + 2]
  }
  if (!bins.size) return []
  const points = [...bins.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, bin]) => {
      const rgb = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]
      return { n: bin.n, rgb, lab: toLab(...rgb) }
    })
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
  // the heaviest bin, then each time the bin whose weight × distance² to its nearest centre is largest
  let first = points[0]
  for (const p of points) if (p.n > first.n) first = p
  const centres = [first.lab]
  while (centres.length < Math.min(k, points.length)) {
    let best = null
    let bestScore = -1
    for (const p of points) {
      const score = p.n * Math.min(...centres.map((c) => d2(p.lab, c)))
      if (score > bestScore) {
        bestScore = score
        best = p
      }
    }
    if (!best || bestScore <= 0) break
    centres.push(best.lab)
  }
  let clusters = []
  for (let round = 0; round < 16; round++) {
    clusters = centres.map(() => ({ n: 0, lab: [0, 0, 0], rgb: [0, 0, 0] }))
    for (const p of points) {
      let nearest = 0
      for (let c = 1; c < centres.length; c++)
        if (d2(p.lab, centres[c]) < d2(p.lab, centres[nearest])) nearest = c
      const cl = clusters[nearest]
      cl.n += p.n
      for (let j = 0; j < 3; j++) {
        cl.lab[j] += p.lab[j] * p.n
        cl.rgb[j] += p.rgb[j] * p.n
      }
    }
    let moved = false
    clusters.forEach((cl, c) => {
      if (!cl.n) return
      const next = cl.lab.map((v) => v / cl.n)
      if (d2(next, centres[c]) > 0.01) moved = true
      centres[c] = next
    })
    if (!moved) break
  }
  return clusters
    .filter((cl) => cl.n)
    .map((cl, index) => ({ index, n: cl.n, hex: hex(cl.rgb.map((v) => v / cl.n)) }))
    .sort((a, b) => b.n - a.n || a.index - b.index)
    .map((cl) => cl.hex)
}

/** Share of a picture's pixels that are (nearly) transparent. */
export function transparentShare(rgba) {
  let clear = 0
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 16) clear++
  return clear / (rgba.length / 4 || 1)
}

/** Whether a picture is a cut-out: a figure on a transparent ground. */
export const isCutout = (rgba) => transparentShare(rgba) >= CUTOUT_SHARE

/**
 * Detail at each pixel: the gradient of L*, a* and b* (a* and b* at half weight) over
 * neighbouring pixels, the picture laid on white. High on edges and texture, low on calm
 * areas (sky, a wall, a plain ground, a soft blur).
 * @returns {Float32Array} `width × height`
 */
export function detailMap(rgba, width, height) {
  const n = width * height
  const L = new Float32Array(n)
  const A = new Float32Array(n)
  const B = new Float32Array(n)
  for (let p = 0; p < n; p++) {
    const alpha = rgba[p * 4 + 3] / 255
    const over = (v) => v * alpha + 255 * (1 - alpha)
    const [l, a, b] = toLab(over(rgba[p * 4]), over(rgba[p * 4 + 1]), over(rgba[p * 4 + 2]))
    L[p] = l * 2.55
    A[p] = a
    B[p] = b
  }
  const detail = new Float32Array(n)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const right = x + 1 < width ? p + 1 : p
      const left = x > 0 ? p - 1 : p
      const down = y + 1 < height ? p + width : p
      const up = y > 0 ? p - width : p
      const g = (C) => (Math.abs(C[right] - C[left]) + Math.abs(C[down] - C[up])) / 2
      detail[p] = g(L) + (g(A) + g(B)) / 2
    }
  return detail
}

/** mean detail over the rectangle [x0, x1) × [y0, y1) */
function meanOver(detail, width, x0, x1, y0, y1) {
  let sum = 0
  let count = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      sum += detail[y * width + x]
      count++
    }
  return count ? sum / count : 0
}

/**
 * How busy each side's band is (the mean of its two calmer thirds along the side: text
 * needs most of the band, so one busy corner does not spoil it).
 * @returns {Record<'left'|'right'|'top'|'bottom', { band: number }>}
 */
export function sideDetail(detail, width, height) {
  const out = /** @type {Record<'left'|'right'|'top'|'bottom', { band: number }>} */ ({})
  for (const side of ['left', 'right', 'top', 'bottom']) {
    const vertical = side === 'left' || side === 'right'
    const span = Math.max(1, Math.round((vertical ? width : height) * BAND[side]))
    const [x0, x1, y0, y1] =
      side === 'left'
        ? [0, span, 0, height]
        : side === 'right'
          ? [width - span, width, 0, height]
          : side === 'top'
            ? [0, width, 0, span]
            : [0, width, height - span, height]
    const parts = []
    for (let part = 0; part < 3; part++) {
      const along = vertical ? height : width
      const a = Math.floor((along * part) / 3)
      const b = Math.floor((along * (part + 1)) / 3)
      const value = vertical
        ? meanOver(detail, width, x0, x1, a, b)
        : meanOver(detail, width, a, b, y0, y1)
      parts.push(value)
    }
    // the band's two calmer thirds: text needs most of the band, not every corner of it
    parts.sort((a, b) => a - b)
    const band = (parts[0] + parts[1]) / 2
    out[side] = { band }
  }
  return out
}

/**
 * Where text can sit on a picture (IMAGES.md, Picture library records): the calmest
 * side whose band is calm in itself and much calmer than the opposite band (`left`,
 * `right`, `top`, `bottom`; left and right preferred), `any` when every side is quiet,
 * `center` when the middle is calm inside a busy border (a wreath, a frame), else `none`.
 * `hint`, the side the picture's prompt asked to keep calm, wins when its band is fairly
 * calm.
 * @param {Uint8Array | Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {string} [hint]
 */
export function textSideOf(rgba, width, height, hint) {
  const detail = detailMap(rgba, width, height)
  const sides = sideDetail(detail, width, height)
  const band = (side) => sides[side].band
  const opposite = (side) => sides[OPPOSITE[side]].band
  if (Object.keys(sides).every((side) => band(side) <= QUIET)) return 'any'
  if (hint && sides[hint] && band(hint) <= HINT_CALM && band(hint) <= HINT_CALMER * opposite(hint))
    return hint
  const calm = Object.keys(sides).filter(
    (side) => band(side) <= QUIET || (band(side) <= CALM && band(side) <= CALMER * opposite(side)),
  )
  if (calm.length) {
    const score = (side) => band(side) / (side === 'left' || side === 'right' ? COLUMN_BIAS : 1)
    return calm.reduce((best, side) => (score(side) < score(best) ? side : best))
  }
  // the middle half in each direction, against the ring around it
  const x0 = Math.floor(width / 4)
  const x1 = Math.ceil((width * 3) / 4)
  const y0 = Math.floor(height / 4)
  const y1 = Math.ceil((height * 3) / 4)
  const middle = meanOver(detail, width, x0, x1, y0, y1)
  const all = meanOver(detail, width, 0, width, 0, height) * width * height
  const ring = (all - middle * (x1 - x0) * (y1 - y0)) / (width * height - (x1 - x0) * (y1 - y0))
  if (middle <= CALM && middle <= CALMER * ring) return 'center'
  return 'none'
}

const SUBJECT_RE = /\bSubject:\s*([^]*?)(?:\.(?=\s+[A-Z])|\.\s*$|$)/

/**
 * The prompt's "Subject:" sentence (AUTHORING.md, Restylable templates), as written,
 * without the label and the final full stop; undefined when the prompt has none.
 */
export function subjectSentence(prompt) {
  const match = SUBJECT_RE.exec(prompt ?? '')
  const text = match?.[1]?.replace(/\s+/g, ' ').trim()
  return text || undefined
}

const SIDE_WORDS = {
  left: 'left',
  right: 'right',
  top: 'top',
  upper: 'top',
  bottom: 'bottom',
  lower: 'bottom',
}
const HINT_RE =
  /(?:keep|leave|leaving|with)\s+(?:the\s+)?(left|right|top|bottom|upper|lower)\s+(?:\d+\s*%\s+|third\s+|half\s+|side\s+|portion\s+)?(?:of the (?:frame|image|picture)\s+)?(?:calm|empty|clear|quiet|open|uncluttered)|(?:negative|empty|open|clean|copy)\s+space\s+(?:on|at|in|to(?:ward)?s?)\s+(?:the\s+)?(left|right|top|bottom|upper|lower)/i

/** The side a prompt asks to keep calm for text, or undefined. */
export function promptTextSide(prompt) {
  const match = HINT_RE.exec(prompt ?? '')
  return match ? SIDE_WORDS[(match[1] ?? match[2]).toLowerCase()] : undefined
}

/**
 * Everything measured from one picture's pixels.
 * @returns {{ palette: string[], textSide: string, cutout: boolean }}
 */
export function measurePixels(rgba, width, height, prompt) {
  return {
    palette: paletteOf(rgba),
    textSide: textSideOf(rgba, width, height, promptTextSide(prompt)),
    cutout: isCutout(rgba),
  }
}
