// SPDX-License-Identifier: Apache-2.0
// PowerPoint's newer charts (chartex parts) the renderer has no layout for: waterfall,
// histogram, Pareto, box and whisker, treemap (docs/spec/pptx-mapping.md, Charts). They
// are read here and drawn as an SVG picture, like the funnel and the sunburst.
import { XMLParser } from 'fast-xml-parser'
import { escapeXmlAttr } from '@gladoffice/pptx-engine'

type ChartExKind = 'waterfall' | 'histogram' | 'pareto' | 'boxWhisker' | 'treemap'

interface ChartEx {
  kind: ChartExKind
  title?: string
  /** category levels, the leaf level first (a treemap's parents follow) */
  levels: string[][]
  series: { name?: string; values: (number | null)[] }[]
  /** waterfall: the points that are totals */
  subtotals?: number[]
  /** histogram and Pareto: the bins */
  binCount?: number
  binSize?: number
  /** box and whisker: inclusive or exclusive quartiles */
  quartiles?: 'inclusive' | 'exclusive'
  palette: string[]
}

const OFFICE = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47']
const MAX_POINTS = 10000

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
  isArray: (name) =>
    ['cx:data', 'cx:lvl', 'cx:pt', 'cx:series', 'cx:numDim', 'cx:strDim', 'cx:idx'].includes(name),
})

/** a node of the parsed tree (fast-xml-parser): attributes as `@_name`, children by tag */
type Xml = unknown

/** `node[key]`, or undefined when node is not an object or array */
const at = (node: Xml, key: string | number): Xml =>
  node !== null && typeof node === 'object' ? (node as Record<string, Xml>)[key] : undefined
/** a list the parser always makes an array (its `isArray` tags), or [] when absent */
const list = (node: Xml): Xml[] => (Array.isArray(node) ? node : [])
/** `parseInt` of an attribute, as the parser keeps it (a string, or absent: NaN) */
const int = (node: Xml) => parseInt(node as string, 10)

function level(lvl: Xml): string[] {
  const n = Math.min(Math.max(0, int(at(lvl, '@_ptCount')) || 0), MAX_POINTS)
  const out = Array.from({ length: n }, () => '')
  for (const pt of list(at(lvl, 'cx:pt'))) {
    const i = int(at(pt, '@_idx'))
    if (i >= 0 && i < n)
      out[i] = typeof pt === 'object' ? String(at(pt, '#text') ?? '') : String(pt)
  }
  return out
}

function text(node: Xml): string {
  if (node == null) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(text).join('')
  if (typeof node === 'object')
    return Object.entries(node)
      .filter(([k]) => !k.startsWith('@_'))
      .map(([, v]) => text(v))
      .join('')
  return ''
}

/** A chartex part as one of the charts drawn here, or null (funnel, sunburst, others). */
export function parseChartEx(xml: string, palette: string[] = OFFICE): ChartEx | null {
  let doc: Xml
  try {
    doc = parser.parse(xml)
  } catch {
    return null
  }
  const space = at(doc, 'cx:chartSpace')
  const chart = at(space, 'cx:chart')
  const all = list(at(at(at(chart, 'cx:plotArea'), 'cx:plotAreaRegion'), 'cx:series'))
  const layouts = all.map((s) => String(at(s, '@_layoutId') ?? ''))
  const main = all[0]
  const id = layouts[0]
  let kind: ChartExKind | null = null
  if (id === 'waterfall') kind = 'waterfall'
  else if (id === 'treemap') kind = 'treemap'
  else if (id === 'boxWhisker') kind = 'boxWhisker'
  else if (id === 'clusteredColumn') kind = layouts.includes('paretoLine') ? 'pareto' : 'histogram'
  if (!kind || !main) return null

  const datas = list(at(at(space, 'cx:chartData'), 'cx:data'))
  const dataOf = (s: Xml) =>
    datas.find((d) => String(at(d, '@_id')) === String(at(at(s, 'cx:dataId'), '@_val') ?? '0')) ??
    datas[0]
  const numbers = (d: Xml) =>
    level(at(at(at(at(d, 'cx:numDim'), 0), 'cx:lvl'), 0)).map((v) => {
      const n = parseFloat(v)
      return Number.isFinite(n) ? n : null
    })
  const owned =
    kind === 'boxWhisker' ? all.filter((s) => at(s, '@_layoutId') === 'boxWhisker') : [main]
  const series = owned.map((s) => ({
    name: text(at(s, 'cx:tx')) || undefined,
    values: numbers(dataOf(s)),
  }))
  if (!series.some((s) => s.values.some((v) => v != null))) return null
  const levels: string[][] = list(at(at(at(dataOf(main), 'cx:strDim'), 0), 'cx:lvl')).map(level)

  const out: ChartEx = { kind, levels, series, palette: palette.length >= 3 ? palette : OFFICE }
  const title = at(chart, 'cx:title')
  if (title !== undefined) out.title = text(at(title, 'cx:tx')).trim() || 'Chart Title'
  const layout = at(main, 'cx:layoutPr')
  if (kind === 'waterfall') {
    out.subtotals = list(at(at(layout, 'cx:subtotals'), 'cx:idx'))
      .map((i) => int(at(i, '@_val')))
      .filter((i) => Number.isFinite(i))
  }
  const binning = at(layout, 'cx:binning')
  if (binning) {
    const count = parseInt(
      text(at(at(binning, 'cx:binCount'), '@_val') ?? at(binning, 'cx:binCount')),
      10,
    )
    const size = parseFloat(
      text(at(at(binning, 'cx:binSize'), '@_val') ?? at(binning, 'cx:binSize')),
    )
    if (count > 0) out.binCount = Math.min(count, 1000)
    if (size > 0) out.binSize = size
  }
  if (kind === 'boxWhisker')
    out.quartiles =
      at(at(layout, 'cx:statistics'), '@_quartileMethod') === 'inclusive'
        ? 'inclusive'
        : 'exclusive'
  return out
}

// ── drawing ─────────────────────────────────────────────────────────────

const INK = '#595959'
const GRID = '#D9D9D9'
const n = (v: number) => String(Math.round(v * 100) / 100)

/** round axis steps: 1, 2 or 5 times a power of ten */
function niceScale(lo: number, hi: number, ticks = 5) {
  if (lo === hi) hi = lo + 1
  const raw = (hi - lo) / ticks
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p
  return { min: Math.floor(lo / step) * step, max: Math.ceil(hi / step) * step, step }
}

const label = (v: number) =>
  Math.abs(v) >= 1000 || Number.isInteger(v)
    ? Math.round(v).toLocaleString('en-US')
    : String(Math.round(v * 100) / 100)

interface Frame {
  out: string[]
  x: number
  y: number
  w: number
  h: number
  fs: number
}

/** title, value axis with gridlines, and the plot box left for the bars */
function frame(c: ChartEx, w: number, h: number, lo: number, hi: number, right = false) {
  const fs = Math.max(10, Math.min(20, Math.round(Math.min(w, h) / 26)))
  const out: string[] = []
  let top = fs
  if (c.title) {
    out.push(
      `<text x="${n(w / 2)}" y="${n(fs * 1.6)}" text-anchor="middle" font-size="${n(fs * 1.4)}" fill="${INK}">${escapeXmlAttr(c.title)}</text>`,
    )
    top = fs * 3
  }
  const scale = niceScale(Math.min(0, lo), Math.max(0, hi))
  const left = fs * (Math.max(label(scale.max).length, label(scale.min).length) * 0.6 + 1)
  const f: Frame = {
    out,
    x: left,
    y: top,
    w: w - left - fs * (right ? 3.5 : 1),
    h: h - top - fs * 2.5,
    fs,
  }
  const yOf = (v: number) => f.y + f.h - ((v - scale.min) / (scale.max - scale.min)) * f.h
  for (let v = scale.min; v <= scale.max + scale.step / 2; v += scale.step) {
    const y = yOf(v)
    out.push(
      `<line x1="${n(f.x)}" y1="${n(y)}" x2="${n(f.x + f.w)}" y2="${n(y)}" stroke="${GRID}" stroke-width="1"/>`,
      `<text x="${n(f.x - fs * 0.4)}" y="${n(y + fs * 0.35)}" text-anchor="end" font-size="${fs}" fill="${INK}">${escapeXmlAttr(label(v))}</text>`,
    )
  }
  return { f, yOf }
}

function categoryLabels(f: Frame, labels: string[], slot: number) {
  labels.forEach((l, i) => {
    const max = Math.max(1, Math.floor(slot / (f.fs * 0.55)))
    const shown = l.length > max ? `${l.slice(0, Math.max(1, max - 1))}…` : l
    f.out.push(
      `<text x="${n(f.x + slot * (i + 0.5))}" y="${n(f.y + f.h + f.fs * 1.3)}" text-anchor="middle" font-size="${f.fs}" fill="${INK}">${escapeXmlAttr(shown)}</text>`,
    )
  })
}

function waterfall(c: ChartEx, w: number, h: number): string[] {
  const values = c.series[0]!.values.map((v) => v ?? 0)
  const totals = new Set(c.subtotals ?? [])
  const bars: { from: number; to: number; kind: number }[] = []
  let run = 0
  values.forEach((v, i) => {
    if (totals.has(i)) {
      bars.push({ from: 0, to: v, kind: 2 })
      run = v
    } else {
      bars.push({ from: run, to: run + v, kind: v >= 0 ? 0 : 1 })
      run += v
    }
  })
  const ends = bars.flatMap((b) => [b.from, b.to])
  const { f, yOf } = frame(c, w, h, Math.min(...ends), Math.max(...ends))
  const slot = f.w / Math.max(1, bars.length)
  bars.forEach((b, i) => {
    const y1 = yOf(Math.max(b.from, b.to))
    const y2 = yOf(Math.min(b.from, b.to))
    f.out.push(
      `<rect x="${n(f.x + slot * (i + 0.2))}" y="${n(y1)}" width="${n(slot * 0.6)}" height="${n(Math.max(1, y2 - y1))}" fill="${c.palette[b.kind]}"/>`,
    )
    // the connector to the next bar
    if (i < bars.length - 1)
      f.out.push(
        `<line x1="${n(f.x + slot * (i + 0.8))}" y1="${n(yOf(b.to))}" x2="${n(f.x + slot * (i + 1.2))}" y2="${n(yOf(b.to))}" stroke="${INK}" stroke-width="1"/>`,
      )
  })
  categoryLabels(f, c.levels[0] ?? values.map((_, i) => String(i + 1)), slot)
  return f.out
}

/** Excel's bins: a count, a width, or Scott's rule */
function bins(c: ChartEx, values: number[]): { label: string; count: number }[] {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length)
  const width =
    c.binSize ??
    (c.binCount
      ? (hi - lo) / c.binCount || 1
      : (3.5 * sd) / Math.cbrt(values.length) || hi - lo || 1)
  const count = Math.max(1, Math.min(200, Math.ceil((hi - lo) / width) || 1))
  const out = Array.from({ length: count }, (_, i) => {
    const a = lo + i * width
    const b = a + width
    return { label: `${i ? '(' : '['}${label(a)}, ${label(b)}]`, count: 0 }
  })
  for (const v of values)
    out[Math.min(count - 1, Math.max(0, Math.ceil((v - lo) / width) - 1))]!.count++
  return out
}

function histogram(c: ChartEx, w: number, h: number, pareto: boolean): string[] {
  const values = c.series[0]!.values.filter((v): v is number => v != null)
  let groups: { label: string; count: number }[]
  if (pareto && c.levels[0]?.length && !c.binCount && !c.binSize) {
    // Pareto of categories: each category's total, largest first
    const totals = new Map<string, number>()
    c.series[0]!.values.forEach((v, i) => {
      const k = c.levels[0]![i] ?? ''
      totals.set(k, (totals.get(k) ?? 0) + (v ?? 0))
    })
    groups = [...totals].map(([l, count]) => ({ label: l, count }))
  } else groups = bins(c, values)
  if (pareto) groups.sort((a, b) => b.count - a.count)
  const { f, yOf } = frame(c, w, h, 0, Math.max(...groups.map((g) => g.count)), pareto)
  const slot = f.w / Math.max(1, groups.length)
  groups.forEach((g, i) => {
    const y = yOf(g.count)
    f.out.push(
      `<rect x="${n(f.x + slot * i + (pareto ? slot * 0.1 : 0.5))}" y="${n(y)}" width="${n(pareto ? slot * 0.8 : slot - 1)}" height="${n(f.y + f.h - y)}" fill="${c.palette[0]}"/>`,
    )
  })
  if (pareto) {
    const total = groups.reduce((a, g) => a + g.count, 0) || 1
    let run = 0
    const points = groups.map((g, i) => {
      run += g.count
      return `${n(f.x + slot * (i + 0.5))},${n(f.y + f.h - (run / total) * f.h)}`
    })
    f.out.push(
      `<polyline points="${points.join(' ')}" fill="none" stroke="${c.palette[1]}" stroke-width="${n(f.fs / 6)}"/>`,
    )
    for (let p = 0; p <= 100; p += 20)
      f.out.push(
        `<text x="${n(f.x + f.w + f.fs * 0.4)}" y="${n(f.y + f.h - (p / 100) * f.h + f.fs * 0.35)}" font-size="${f.fs}" fill="${INK}">${p}%</text>`,
      )
  }
  categoryLabels(
    f,
    groups.map((g) => g.label),
    slot,
  )
  return f.out
}

/** quartile by Excel's QUARTILE.INC or QUARTILE.EXC */
function quartile(sorted: number[], q: number, inclusive: boolean): number {
  const m = sorted.length
  const pos = inclusive ? (m - 1) * q : (m + 1) * q - 1
  const i = Math.min(m - 1, Math.max(0, Math.floor(pos)))
  const frac = Math.min(1, Math.max(0, pos - i))
  return sorted[i]! + (sorted[Math.min(m - 1, i + 1)]! - sorted[i]!) * frac
}

function boxWhisker(c: ChartEx, w: number, h: number): string[] {
  const sets = c.series.map((s) =>
    s.values.filter((v): v is number => v != null).sort((a, b) => a - b),
  )
  const all = sets.flat()
  const { f, yOf } = frame(c, w, h, Math.min(...all), Math.max(...all))
  const slot = f.w / Math.max(1, sets.length)
  const inclusive = c.quartiles === 'inclusive'
  sets.forEach((s, i) => {
    if (!s.length) return
    const color = c.palette[i % c.palette.length]!
    const q1 = quartile(s, 0.25, inclusive)
    const med = quartile(s, 0.5, inclusive)
    const q3 = quartile(s, 0.75, inclusive)
    const iqr = q3 - q1
    const inside = s.filter((v) => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr)
    const lo = inside[0] ?? q1
    const hi = inside.at(-1) ?? q3
    const cx = f.x + slot * (i + 0.5)
    const bw = slot * 0.5
    const mean = s.reduce((a, b) => a + b, 0) / s.length
    f.out.push(
      `<line x1="${n(cx)}" y1="${n(yOf(hi))}" x2="${n(cx)}" y2="${n(yOf(lo))}" stroke="${INK}" stroke-width="1"/>`,
      `<line x1="${n(cx - bw / 4)}" y1="${n(yOf(hi))}" x2="${n(cx + bw / 4)}" y2="${n(yOf(hi))}" stroke="${INK}" stroke-width="1"/>`,
      `<line x1="${n(cx - bw / 4)}" y1="${n(yOf(lo))}" x2="${n(cx + bw / 4)}" y2="${n(yOf(lo))}" stroke="${INK}" stroke-width="1"/>`,
      `<rect x="${n(cx - bw / 2)}" y="${n(yOf(q3))}" width="${n(bw)}" height="${n(Math.max(1, yOf(q1) - yOf(q3)))}" fill="${color}" stroke="${INK}" stroke-width="1"/>`,
      `<line x1="${n(cx - bw / 2)}" y1="${n(yOf(med))}" x2="${n(cx + bw / 2)}" y2="${n(yOf(med))}" stroke="${INK}" stroke-width="1.5"/>`,
      `<text x="${n(cx)}" y="${n(yOf(mean) + f.fs * 0.35)}" text-anchor="middle" font-size="${f.fs}" fill="${INK}">×</text>`,
    )
    for (const v of s.filter((v) => !inside.includes(v)))
      f.out.push(
        `<circle cx="${n(cx)}" cy="${n(yOf(v))}" r="${n(f.fs / 4)}" fill="none" stroke="${color}"/>`,
      )
  })
  categoryLabels(
    f,
    c.series.map((s, i) => s.name ?? `Series ${i + 1}`),
    slot,
  )
  return f.out
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** squarified treemap: rows that keep the rectangles close to square */
function squarify(sizes: number[], box: Box): Box[] {
  const total = sizes.reduce((a, b) => a + b, 0)
  const out: Box[] = new Array(sizes.length)
  const order = sizes.map((s, i) => ({ s: (s / (total || 1)) * box.w * box.h, i }))
  order.sort((a, b) => b.s - a.s)
  let rest = { ...box }
  let row: typeof order = []
  const worst = (r: typeof order, side: number) => {
    const sum = r.reduce((a, b) => a + b.s, 0)
    const max = Math.max(...r.map((e) => e.s))
    const min = Math.min(...r.map((e) => e.s))
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min))
  }
  const place = (r: typeof order) => {
    const sum = r.reduce((a, b) => a + b.s, 0)
    const wide = rest.w >= rest.h
    const thick = sum / (wide ? rest.h : rest.w) || 0
    let at = 0
    for (const e of r) {
      const len = e.s / (thick || 1)
      out[e.i] = wide
        ? { x: rest.x, y: rest.y + at, w: thick, h: len }
        : { x: rest.x + at, y: rest.y, w: len, h: thick }
      at += len
    }
    rest = wide
      ? { x: rest.x + thick, y: rest.y, w: rest.w - thick, h: rest.h }
      : { x: rest.x, y: rest.y + thick, w: rest.w, h: rest.h - thick }
  }
  for (const e of order) {
    const side = Math.min(rest.w, rest.h)
    if (!row.length || worst([...row, e], side) <= worst(row, side)) row.push(e)
    else {
      place(row)
      row = [e]
    }
  }
  if (row.length) place(row)
  return out.map((b) => b ?? { x: box.x, y: box.y, w: 0, h: 0 })
}

function treemap(c: ChartEx, w: number, h: number): string[] {
  const fs = Math.max(10, Math.min(20, Math.round(Math.min(w, h) / 26)))
  const out: string[] = []
  let top = 0
  if (c.title) {
    out.push(
      `<text x="${n(w / 2)}" y="${n(fs * 1.6)}" text-anchor="middle" font-size="${n(fs * 1.4)}" fill="${INK}">${escapeXmlAttr(c.title)}</text>`,
    )
    top = fs * 2.6
  }
  const sizes = c.series[0]!.values.map((v) => Math.max(0, v ?? 0))
  const leaves = c.levels[0] ?? sizes.map((_, i) => String(i + 1))
  // the top level groups the leaves (one colour each); a single level is its own group
  const parents = c.levels.length > 1 ? c.levels[c.levels.length - 1]! : leaves
  const names: string[] = []
  parents.forEach((p, i) => {
    // a sparse parent level names only the first leaf of each group
    const name = p || names[i - 1] || ''
    names.push(name)
  })
  // each group's leaves, groups in order of first appearance
  const byName = new Map<string, number[]>()
  names.forEach((name, i) => {
    const members = byName.get(name) ?? []
    if (i < sizes.length) members.push(i)
    byName.set(name, members)
  })
  const groups = [...byName.values()]
  const area = { x: 1, y: top + 1, w: w - 2, h: h - top - 2 }
  const groupBoxes = squarify(
    groups.map((members) => members.reduce((a, i) => a + sizes[i]!, 0)),
    area,
  )
  groups.forEach((members, gi) => {
    const boxes = squarify(
      members.map((i) => sizes[i]!),
      groupBoxes[gi]!,
    )
    const color = c.palette[gi % c.palette.length]!
    members.forEach((i, k) => {
      const b = boxes[k]!
      out.push(
        `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(Math.max(0, b.w))}" height="${n(Math.max(0, b.h))}" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>`,
      )
      if (b.w > fs * 2 && b.h > fs * 1.5)
        out.push(
          `<text x="${n(b.x + fs * 0.4)}" y="${n(b.y + fs * 1.2)}" font-size="${fs}" fill="#FFFFFF">${escapeXmlAttr(leaves[i] ?? '')}</text>`,
        )
    })
  })
  return out
}

/** The chart drawn into a `width` × `height` px box, as an SVG document. */
export function chartExSvg(c: ChartEx, width: number, height: number): string {
  const body =
    c.kind === 'waterfall'
      ? waterfall(c, width, height)
      : c.kind === 'boxWhisker'
        ? boxWhisker(c, width, height)
        : c.kind === 'treemap'
          ? treemap(c, width, height)
          : histogram(c, width, height, c.kind === 'pareto')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}" font-family="Calibri, Carlito, sans-serif">${body.join('')}</svg>`
}
