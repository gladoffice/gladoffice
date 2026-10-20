// SPDX-License-Identifier: MIT
// Layout features of a template (docs/spec/template-semantics.md, Layout features): six
// numbers the layout item of a visual style ranks templates by. Plain JavaScript without
// Node imports: the catalogue build computes them and the shell decodes them.

/** `align` values, indexed by their code in the layout files */
export const ALIGNS = ['left', 'center', 'mixed']

/** group roles that make a group one element (a drawn picture, a chart…) */
const MEDIA = new Set(['picture', 'logo', 'icon', 'chart', 'table', 'video', 'qr'])
/** decoration that is the page itself, never an element */
const BACKGROUND = new Set(['ground', 'texture'])
/** decoration that covers no space: surfaces content sits on, and strokes */
const NO_COVER = new Set(['card', 'border', 'divider', 'connector', 'ornament-line'])
const COLUMNS = 100
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}]/u
const visible = (s) => [...String(s ?? '').replace(/\s+/gu, '')].length

/** A shape's fill shows: a colour with some alpha, a gradient, a picture or a pattern */
function filled(el) {
  if (el.fillImage || el.fillPattern) return true
  const fill = el.fill
  if (fill && typeof fill === 'object') return true
  const s = String(fill ?? '')
    .trim()
    .toLowerCase()
  if (!s || s === 'none' || s === 'transparent') return false
  if (/^#[0-9a-f]{8}$/.test(s)) return s.slice(7) !== '00'
  if (/^#[0-9a-f]{4}$/.test(s)) return s[4] !== '0'
  const alpha = s.match(/^(?:rgba?|hsla?)\(.*[,/]\s*([\d.]+)(%?)\s*\)$/)
  return !(alpha && Number(alpha[1]) === 0)
}

// Transforms are rotations plus translations: (x, y) → (a x + c y + e, b x + d y + f).
const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, angle: 0 }

/** The transform of a group's children: placed relative to it, turned about its centre */
function inside(t, g) {
  const angle = g.rotation || 0
  const r = (angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(r), Math.sin(r)]
  const [cx, cy] = [g.width / 2, g.height / 2]
  const e = cx + g.x - (cos * cx - sin * cy)
  const f = cy + g.y - (sin * cx + cos * cy)
  return {
    a: t.a * cos + t.c * sin,
    b: t.b * cos + t.d * sin,
    c: -t.a * sin + t.c * cos,
    d: -t.b * sin + t.d * cos,
    e: t.a * e + t.c * f + t.e,
    f: t.b * e + t.d * f + t.f,
    angle: t.angle + angle,
  }
}

/** The element's rotated bounding box in page coordinates */
function boxOf(t, el) {
  const px = el.x + el.width / 2
  const py = el.y + el.height / 2
  const cx = t.a * px + t.c * py + t.e
  const cy = t.b * px + t.d * py + t.f
  const r = ((t.angle + (el.rotation || 0)) * Math.PI) / 180
  const cos = Math.abs(Math.cos(r))
  const sin = Math.abs(Math.sin(r))
  const hw = (el.width * cos + el.height * sin) / 2
  const hh = (el.width * sin + el.height * cos) / 2
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh }
}

/** The page's elements (template-semantics.md, Layout features › Elements) with their boxes */
function elementsOf(page, width, height) {
  const out = []
  const walk = (els, t) => {
    for (const el of els ?? []) {
      if (el.hidden || el.opacity === 0) continue
      if (el.type === 'group' && !el.deco && !MEDIA.has(el.role)) {
        walk(el.children, inside(t, el))
        continue
      }
      const box = boxOf(t, el)
      if (box.x1 <= 0 || box.y1 <= 0 || box.x0 >= width || box.y0 >= height) continue
      if (el.type === 'text' && !visible(el.text)) continue
      out.push({ el, box })
    }
  }
  walk(page.elements, IDENTITY)
  return out
}

/** Area of a box inside the page */
const clipped = (b, width, height) =>
  Math.max(0, Math.min(b.x1, width) - Math.max(b.x0, 0)) *
  Math.max(0, Math.min(b.y1, height) - Math.max(b.y0, 0))

/** Covered share of the page by the union of `boxes`, on the coarse raster */
function coverage(boxes, width, height) {
  const rows = Math.max(1, Math.round((COLUMNS * height) / width))
  const cw = width / COLUMNS
  const ch = height / rows
  const cells = new Uint8Array(COLUMNS * rows)
  let covered = 0
  for (const b of boxes) {
    const i0 = Math.max(0, Math.ceil(b.x0 / cw - 0.5))
    const i1 = Math.min(COLUMNS - 1, Math.floor(b.x1 / cw - 0.5))
    const j0 = Math.max(0, Math.ceil(b.y0 / ch - 0.5))
    const j1 = Math.min(rows - 1, Math.floor(b.y1 / ch - 0.5))
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (!cells[j * COLUMNS + i]) {
          cells[j * COLUMNS + i] = 1
          covered++
        }
  }
  return covered / cells.length
}

/** (E − L) / (E − 1): how few shared lines the edge positions fall on */
function axisScore(values, tolerance) {
  values.sort((a, b) => a - b)
  let lines = 0
  let start = -Infinity
  for (const v of values)
    if (v - start > tolerance) {
      lines++
      start = v
    }
  return (values.length - lines) / (values.length - 1)
}

function gridScore(items, width) {
  if (items.length < 2) return 0
  const tolerance = Math.max(2, 0.005 * width)
  const xs = items.flatMap(({ box }) => [box.x0, box.x1])
  const ys = items.flatMap(({ box }) => [box.y0, box.y1])
  return (axisScore(xs, tolerance) + axisScore(ys, tolerance)) / 2
}

/** Adds the page's text weights to `pool`: start, center and their total */
function alignWeights(texts, width, pool) {
  const entries = texts.map(({ el, box }) => {
    const rtlText = RTL.test((String(el.text).match(/\p{L}/u) ?? [''])[0])
    const paragraphs = el.paragraphs?.length ? el.paragraphs : [{ runs: [{ text: el.text }] }]
    const chars = paragraphs.map((p) => visible((p.runs ?? []).map((r) => r.text).join('')))
    const total = chars.reduce((s, n) => s + n, 0)
    const weight = el.width * el.height
    return {
      box,
      parts: paragraphs.map((p, i) => {
        const rtl = Boolean(p.rtl) || rtlText
        const align = p.align ?? el.align ?? 'left'
        const kind =
          align === 'center'
            ? 'center'
            : align === 'justify' || align === (rtl ? 'right' : 'left')
              ? 'start'
              : 'end'
        return { rtl, kind, weight: weight * (total ? chars[i] / total : 1 / paragraphs.length) }
      }),
    }
  })
  const edge = (box, rtl) => (rtl ? box.x1 : box.x0)
  for (const entry of entries)
    for (const part of entry.parts) {
      let kind = part.kind
      if (
        kind === 'center' &&
        Math.abs((entry.box.x0 + entry.box.x1) / 2 - width / 2) > 0.05 * width &&
        entries.some(
          (other) =>
            other !== entry &&
            other.parts.some((p) => p.kind === 'start' && p.rtl === part.rtl) &&
            Math.abs(edge(other.box, part.rtl) - edge(entry.box, part.rtl)) <= 0.01 * width,
        )
      )
        kind = 'start'
      if (kind !== 'end') pool[kind] += part.weight
      pool.total += part.weight
    }
}

/**
 * `{ density, textDensity, align, whitespace, grid, pictureShare }` of a template,
 * unrounded. `kindOf(name)` gives the manifest kind of the `asset:` picture `name`.
 */
export function layoutFeatures(template, { kindOf } = {}) {
  const width = template.width
  let area = 0
  let count = 0
  let chars = 0
  let covered = 0
  let pictures = 0
  let grid = 0
  const pool = { start: 0, center: 0, total: 0 }
  for (const page of template.pages) {
    if (page.hidden) continue
    const height = page.height ?? template.height
    const a = width * height
    const items = elementsOf(page, width, height)
    const counted = items.filter(({ el }) => !BACKGROUND.has(el.deco))
    const covering = counted.filter(
      ({ el, box }) =>
        clipped(box, width, height) < 0.9 * a &&
        el.type !== 'line' &&
        !NO_COVER.has(el.deco) &&
        el.ornamentKind !== 'frame' &&
        (el.type !== 'shape' || filled(el)),
    )
    const picture = items.filter(
      ({ el }) =>
        el.role === 'picture' ||
        el.role === 'logo' ||
        (el.type === 'image' &&
          (BACKGROUND.has(el.deco)
            ? String(el.src).startsWith('asset:') && kindOf?.(el.src.slice(6)) === 'photo'
            : !el.role && !el.deco)),
    )
    if (page.backgroundImage) picture.push({ box: { x0: 0, y0: 0, x1: width, y1: height } })
    area += a
    count += counted.length
    chars += counted.reduce((s, { el }) => s + (el.type === 'text' ? visible(el.text) : 0), 0)
    covered +=
      coverage(
        covering.map(({ box }) => box),
        width,
        height,
      ) * a
    pictures +=
      coverage(
        picture.map(({ box }) => box),
        width,
        height,
      ) * a
    grid += gridScore(counted, width) * a
    alignWeights(
      counted.filter(({ el }) => el.type === 'text' && !el.deco),
      width,
      pool,
    )
  }
  const align = !pool.total
    ? 'mixed'
    : pool.start / pool.total >= 0.7
      ? 'left'
      : pool.center / pool.total >= 0.7
        ? 'center'
        : 'mixed'
  if (!area) return { density: 0, textDensity: 0, align, whitespace: 1, grid: 0, pictureShare: 0 }
  return {
    density: (count / area) * 1e6,
    textDensity: (chars / area) * 1e6,
    align,
    whitespace: 1 - covered / area,
    grid: grid / area,
    pictureShare: pictures / area,
  }
}

const round3 = (x) => (x ? Number(x.toPrecision(3)) : 0)

/** The row written to `layout/<category>.json`: numbers to three significant digits */
export function encodeLayoutFeatures(f) {
  return [
    round3(f.density),
    round3(f.textDensity),
    ALIGNS.indexOf(f.align),
    round3(f.whitespace),
    round3(f.grid),
    round3(f.pictureShare),
  ]
}

/** A row of `layout/<category>.json` in its object form */
export function decodeLayoutFeatures([
  density,
  textDensity,
  align,
  whitespace,
  grid,
  pictureShare,
]) {
  return { density, textDensity, align: ALIGNS[align], whitespace, grid, pictureShare }
}
