// SPDX-License-Identifier: Apache-2.0
/**
 * The scores of the Docs fidelity harness (tools/docs-fidelity/README.md): how close one
 * rendered page is to another, and how close two lists of words are, without a third-party
 * dependency. PNGs are read with node:zlib; the page scores run on 8-bit grey buffers.
 *
 * - `ssim`: mean structural similarity over 8x8 windows. A mostly white page scores high
 *   whatever its text does, and thin glyph strokes make it harsh on text, so it is reported
 *   but is not the file's score.
 * - `layout`: where the ink is, forgiving how it is drawn. The page is cut into 16 px cells,
 *   each cell's ink density is smoothed over its neighbours, and the score is the weighted
 *   Jaccard overlap of the two density maps (sum of minima over sum of maxima): 1 for the
 *   same lines, paragraphs, tables and pictures in the same places, near 0 for content in other
 *   places or missing. A font that is wider or narrower or has another x-height costs little; a
 *   paragraph a line lower costs some; a box on another side of the page costs a lot. It is the
 *   file's `score`.
 * - `inkF1`: how much of each page's ink lies within 4 px of the other's ink (precision and
 *   recall), which forgives anti-aliasing and sub-pixel shifts but not a line that sits a line
 *   lower, nor another font.
 * - a page whose paper is tinted is whitened before any of this (a page colour that one side
 *   shows and the other does not is a finding of its own, `paper`, not a layout difference).
 * - words: the two documents' word lists are aligned (prefix and suffix, then a
 *   patience diff, then a small table of longest common subsequence), and each matched
 *   word gives a page agreement and a position offset.
 */
import { inflateSync } from 'node:zlib'

/** a pixel darker than this counts as ink for `inkF1` */
export const INK_F1_LEVEL = 160
/** the distance, in pixels, within which two inks agree */
export const INK_F1_RADIUS = 4

const PNG_SIGNATURE = 0x89504e47
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }

/** Width, height and 8-bit grey pixels (alpha composited on white) of a non-interlaced PNG. */
export function readPngGray(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== PNG_SIGNATURE) throw new Error('not a PNG')
  let width = 0
  let height = 0
  let colorType = -1
  const parts = []
  for (let pos = 8; pos + 8 <= buf.length;) {
    const length = buf.readUInt32BE(pos)
    const type = buf.toString('latin1', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
      if (data[8] !== 8 || data[12] !== 0 || !CHANNELS[colorType])
        throw new Error(
          `unsupported PNG (depth ${data[8]}, type ${colorType}, interlace ${data[12]})`,
        )
    } else if (type === 'IDAT') parts.push(data)
    else if (type === 'IEND') break
    pos += 12 + length
  }
  const channels = CHANNELS[colorType]
  const stride = width * channels
  const raw = inflateSync(Buffer.concat(parts))
  if (raw.length < (stride + 1) * height) throw new Error('truncated PNG')
  const gray = new Uint8Array(width * height)
  let prev = new Uint8Array(stride)
  let line = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0
      const b = prev[i]
      const c = i >= channels ? prev[i - channels] : 0
      let predictor = 0
      if (filter === 1) predictor = a
      else if (filter === 2) predictor = b
      else if (filter === 3) predictor = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = (src[i] + predictor) & 255
    }
    for (let x = 0; x < width; x++) {
      const o = x * channels
      let value =
        channels >= 3 ? (299 * line[o] + 587 * line[o + 1] + 114 * line[o + 2]) / 1000 : line[o]
      if (channels === 2 || channels === 4) {
        const alpha = line[o + channels - 1]
        value = (value * alpha + 255 * (255 - alpha)) / 255
      }
      gray[y * width + x] = Math.round(value)
    }
    const swap = prev
    prev = line
    line = swap
  }
  return { width, height, gray }
}

/**
 * `src` made `width` x `height`: a difference of two pixels or less is padded with white or
 * cropped (the two renderers round a page edge differently); a larger one is a different
 * paper, and the page is resized (nearest pixel) with `resized` set.
 */
export function matchSize(src, width, height) {
  if (src.width === width && src.height === height) return { gray: src.gray, resized: false }
  const out = new Uint8Array(width * height).fill(255)
  if (Math.abs(src.width - width) <= 2 && Math.abs(src.height - height) <= 2) {
    const w = Math.min(width, src.width)
    for (let y = 0; y < Math.min(height, src.height); y++)
      out.set(src.gray.subarray(y * src.width, y * src.width + w), y * width)
    return { gray: out, resized: false }
  }
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / height))
    for (let x = 0; x < width; x++)
      out[y * width + x] =
        src.gray[sy * src.width + Math.min(src.width - 1, Math.floor((x * src.width) / width))]
  }
  return { gray: out, resized: true }
}

/** Mean SSIM of two grey pages of the same size over `window` x `window` windows every `stride` pixels. */
export function ssimGray(a, b, width, height, window = 8, stride = 8) {
  if (width < window || height < window) return 1
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  const n = window * window
  let sum = 0
  let count = 0
  for (let y = 0; y + window <= height; y += stride) {
    for (let x = 0; x + window <= width; x += stride) {
      let sa = 0
      let sb = 0
      let saa = 0
      let sbb = 0
      let sab = 0
      for (let dy = 0; dy < window; dy++) {
        const row = (y + dy) * width + x
        for (let dx = 0; dx < window; dx++) {
          const p = a[row + dx]
          const q = b[row + dx]
          sa += p
          sb += q
          saa += p * p
          sbb += q * q
          sab += p * q
        }
      }
      const ma = sa / n
      const mb = sb / n
      sum +=
        ((2 * ma * mb + c1) * (2 * (sab / n - ma * mb) + c2)) /
        ((ma * ma + mb * mb + c1) * (saa / n - ma * ma + (sbb / n - mb * mb) + c2))
      count++
    }
  }
  return sum / count
}

/** the cell size, in pixels, of the `layout` score's density map, and the neighbours that smooth it */
export const LAYOUT_CELL = 16
export const LAYOUT_BLUR = 1

/** Ink density (0 white, 1 black) of each `cell` x `cell` block of a grey page, smoothed over `blur` cells around. */
function inkDensity(gray, width, height, cell, blur) {
  const cw = Math.floor(width / cell)
  const ch = Math.floor(height / cell)
  const raw = new Float64Array(cw * ch)
  for (let y = 0; y < ch * cell; y++) {
    const row = Math.floor(y / cell) * cw
    for (let x = 0; x < cw * cell; x++) raw[row + Math.floor(x / cell)] += 255 - gray[y * width + x]
  }
  const out = new Float64Array(raw.length)
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      let sum = 0
      let n = 0
      for (let dy = -blur; dy <= blur; dy++)
        for (let dx = -blur; dx <= blur; dx++) {
          if (y + dy < 0 || y + dy >= ch || x + dx < 0 || x + dx >= cw) continue
          sum += raw[(y + dy) * cw + x + dx]
          n++
        }
      out[y * cw + x] = sum / n
    }
  return out
}

/** The `layout` score of two grey pages of the same size (1 when both are blank). */
export function layoutScore(a, b, width, height, cell = LAYOUT_CELL, blur = LAYOUT_BLUR) {
  const da = inkDensity(a, width, height, cell, blur)
  const db = inkDensity(b, width, height, cell, blur)
  let min = 0
  let max = 0
  for (let i = 0; i < da.length; i++) {
    min += Math.min(da[i], db[i])
    max += Math.max(da[i], db[i])
  }
  return max ? min / max : 1
}

/** Ink overlap of two grey pages of the same size within `radius` pixels (1 when both are blank). */
export function inkF1(a, b, width, height, radius = INK_F1_RADIUS, level = INK_F1_LEVEL) {
  const w = width + 1
  // how much of `from`'s ink has ink of `to` within `radius` (summed-area table of `to`'s mask)
  const near = (from, to) => {
    const table = new Uint32Array(w * (height + 1))
    for (let y = 0; y < height; y++) {
      let row = 0
      for (let x = 0; x < width; x++) {
        if (to[y * width + x] < level) row++
        table[(y + 1) * w + x + 1] = table[y * w + x + 1] + row
      }
    }
    let ink = 0
    let hit = 0
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - radius) * w
      const y1 = Math.min(height, y + radius + 1) * w
      for (let x = 0; x < width; x++) {
        if (from[y * width + x] >= level) continue
        ink++
        const x0 = Math.max(0, x - radius)
        const x1 = Math.min(width, x + radius + 1)
        if (table[y1 + x1] - table[y0 + x1] - table[y1 + x0] + table[y0 + x0] > 0) hit++
      }
    }
    return { ink, hit }
  }
  const p = near(a, b)
  const r = near(b, a)
  if (!p.ink && !r.ink) return { precision: 1, recall: 1, f1: 1 }
  const precision = p.ink ? p.hit / p.ink : 0
  const recall = r.ink ? r.hit / r.ink : 0
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0
  return { precision, recall, f1 }
}

/** The grey level most pixels of a page have: its paper. */
export function paperLevel(gray) {
  const counts = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) counts[gray[i]]++
  let level = 255
  for (let v = 0; v < 256; v++) if (counts[v] > counts[level]) level = v
  return level
}

/** `gray` with a tinted paper (level 64 to 249) made white, so that a page colour is not read as a layout difference. */
function whitened(gray, level) {
  if (level >= 250 || level < 64) return gray
  const k = 255 / level
  return gray.map((v) => Math.min(255, Math.round(v * k)))
}

/**
 * The scores of one page pair; `reference` (LibreOffice) fixes the size, `ours` is fitted to it.
 * A page whose paper is not white is whitened first, and a paper that differs between the two
 * is reported as `paper` ([reference, ours] grey levels), not scored.
 */
export function scorePage(reference, ours) {
  const fitted = matchSize(ours, reference.width, reference.height)
  const { width, height } = reference
  const paper = [paperLevel(reference.gray), paperLevel(fitted.gray)]
  const a0 = whitened(reference.gray, paper[0])
  const b0 = whitened(fitted.gray, paper[1])
  const { f1, precision, recall } = inkF1(a0, b0, width, height)
  return {
    ssim: ssimGray(a0, b0, width, height),
    layout: layoutScore(a0, b0, width, height),
    inkF1: f1,
    inkPrecision: precision,
    inkRecall: recall,
    resized: fitted.resized,
    ...(Math.abs(paper[0] - paper[1]) > 8 ? { paper } : {}),
    size: [width, height],
    ourSize: [ours.width, ours.height],
  }
}

export const round = (value, digits = 4) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null

/**
 * A file's scores from its page scores. `pages` has one entry per compared page number
 * (a missing page on one side is `null` and scores 0); the file's `score` is the mean
 * `layout` over them, so a page that one renderer breaks off and the other does not
 * costs a whole page.
 */
export function fileScores(pages) {
  if (!pages.length) return { score: null }
  const mean = (key) => pages.reduce((sum, page) => sum + (page ? page[key] : 0), 0) / pages.length
  const of = (page) => (page ? page.layout : 0)
  let worstPage = 0
  pages.forEach((page, i) => {
    if (of(page) < of(pages[worstPage])) worstPage = i
  })
  return {
    score: round(mean('layout')),
    ssim: round(mean('ssim')),
    inkF1: round(mean('inkF1')),
    worstPage: worstPage + 1,
  }
}

const decoded = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')

/** A word as it is compared: compatibility-normalised, zero-width marks gone. */
export const wordKey = (text) =>
  text
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .toLowerCase()

/**
 * The words of `pdftotext -bbox` output: pages with their size in points and their
 * words with the left edge and the vertical centre in pixels at `dpi`.
 */
export function parseBbox(html, dpi = 96) {
  const scale = dpi / 72
  /** @type {{ width: number, height: number, words: { t: string, x: number, y: number }[] }[]} */
  const pages = []
  const pattern =
    /<page width="([\d.]+)" height="([\d.]+)">|<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g
  for (const m of html.matchAll(pattern)) {
    if (m[1]) pages.push({ width: Number(m[1]) * scale, height: Number(m[2]) * scale, words: [] })
    else if (pages.length) {
      const text = wordKey(decoded(m[7]))
      if (text)
        pages.at(-1)?.words.push({
          t: text,
          x: Number(m[3]) * scale,
          y: ((Number(m[4]) + Number(m[6])) / 2) * scale,
        })
    }
  }
  return pages
}

/**
 * Matched index pairs of two token lists, in order. Common ends first, then the tokens
 * that occur once on each side as anchors (longest increasing run), and where a gap is
 * small enough a table of longest common subsequence; a gap that is big and has no anchor
 * stays unmatched.
 */
export function alignTokens(a, b, tableLimit = 4_000_000) {
  const pairs = []
  const align = (a0, a1, b0, b1) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) pairs.push([a0++, b0++])
    const tail = []
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1])
    if (a0 < a1 && b0 < b1) {
      if ((a1 - a0) * (b1 - b0) <= tableLimit) tablePairs(a0, a1, b0, b1)
      else anchorPairs(a0, a1, b0, b1)
    }
    for (let i = tail.length - 1; i >= 0; i--) pairs.push(tail[i])
  }
  const tablePairs = (a0, a1, b0, b1) => {
    const n = a1 - a0
    const m = b1 - b0
    const w = m + 1
    const t = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        t[i * w + j] =
          a[a0 + i] === b[b0 + j]
            ? t[(i + 1) * w + j + 1] + 1
            : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[a0 + i] === b[b0 + j]) pairs.push([a0 + i++, b0 + j++])
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
      else j++
    }
  }
  const anchorPairs = (a0, a1, b0, b1) => {
    const once = new Map()
    for (let i = a0; i < a1; i++) once.set(a[i], once.has(a[i]) ? -1 : i)
    const seen = new Map()
    for (let j = b0; j < b1; j++) seen.set(b[j], seen.has(b[j]) ? -1 : j)
    const anchors = []
    for (let i = a0; i < a1; i++) {
      const j = seen.get(a[i])
      if (j !== undefined && j >= 0 && once.get(a[i]) === i) anchors.push([i, j])
    }
    // longest run increasing in j, patience sorting
    const tops = []
    const link = new Array(anchors.length).fill(-1)
    anchors.forEach(([, j], k) => {
      let lo = 0
      let hi = tops.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (anchors[tops[mid]][1] < j) lo = mid + 1
        else hi = mid
      }
      if (lo > 0) link[k] = tops[lo - 1]
      tops[lo] = k
    })
    const chain = []
    for (let k = tops.length ? tops.at(-1) : -1; k >= 0; k = link[k]) chain.push(anchors[k])
    chain.reverse()
    if (!chain.length) return
    let pa = a0
    let pb = b0
    for (const [i, j] of chain) {
      align(pa, i, pb, j)
      pairs.push([i, j])
      pa = i + 1
      pb = j + 1
    }
    align(pa, a1, pb, b1)
  }
  align(0, a.length, 0, b.length)
  return pairs
}

/** The `q` quantile (0..1) of a list of numbers, null for an empty list. */
export const quantile = (values, q) => {
  if (!values.length) return null
  const sorted = [...values].sort((x, y) => x - y)
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
}

/**
 * How well the words of the reference lie where ours lie. Both lists hold
 * `{ t, page, x, y }` in reading order: the page (0-based), the left edge and the vertical
 * centre in pixels from the page's top left corner. `recall` is the share of the reference
 * words found in ours, `samePage` the share of those on the same page, and the offsets
 * are the median and 90th percentile of the distance in pixels between the matched words
 * of the same page.
 */
export function textScores(reference, ours) {
  const pairs = alignTokens(
    reference.map((w) => w.t),
    ours.map((w) => w.t),
  )
  const dx = []
  const dy = []
  let samePage = 0
  for (const [i, j] of pairs) {
    if (reference[i].page !== ours[j].page) continue
    samePage++
    dx.push(Math.abs(reference[i].x - ours[j].x))
    dy.push(Math.abs(reference[i].y - ours[j].y))
  }
  return {
    loWords: reference.length,
    ourWords: ours.length,
    matched: pairs.length,
    recall: reference.length ? round(pairs.length / reference.length) : null,
    samePage: pairs.length ? round(samePage / pairs.length) : null,
    dxMed: round(quantile(dx, 0.5), 1),
    dxP90: round(quantile(dx, 0.9), 1),
    dyMed: round(quantile(dy, 0.5), 1),
    dyP90: round(quantile(dy, 0.9), 1),
  }
}
