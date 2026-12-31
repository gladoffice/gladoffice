// SPDX-License-Identifier: MIT
// Figures as the library draws them (docs/spec/svg-asset-library.md, 13): every library asset
// group of a template is drawn at rest and compared, pixel by pixel, with the asset as the
// converter inserts it. Its pieces are matched to the asset's by their place in the figure's
// box (the rig's pivots place a cropped or resized figure); the figure is then painted in its
// own order and in the asset's order, and every pixel where another shape shows is a layer-order
// difference (the grandmother's hair under her face, video-flu-jabs-are-in-g35250). Its
// silhouette against the asset's is the shape difference, reported but not refused. `--write`
// puts a figure's pieces back in the asset's order, joining them again as the generators do
// (tools/lib/merge-by-style.mjs). The check needs the git-ignored asset library
// (apps/svg/library); without it nothing is checked.
// usage: bun tools/figure-check.ts [--check | --write | --report <file.json>] [ids...]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { unitedWinding } from '@gladoffice/artboard/utils/winding'
import {
  figureLeaves,
  polyBox,
  raster,
  type Box,
  type FigureLeaf,
  type FigureNode,
  type Layer,
} from './lib/figure-raster'
import { FIGURE_PENDING } from './lib/figure-pending.mjs'
import { setAt, valueAt } from './lib/json-text-edit.mjs'
import { mergeAllByStyle, ownPath, parentPath } from './lib/merge-by-style.mjs'

const TEMPLATES_DIR =
  process.env.TEMPLATES_DIR ?? fileURLToPath(new URL('../templates', import.meta.url))
const LIBRARY_DIR = fileURLToPath(new URL('../../../apps/svg/library/bundles', import.meta.url))

/** how far a template piece may sit from its asset piece, in % of the figure's height */
const TOLERANCE = 2
/** pixels across the figure's longer side */
const RES = 200
/** a figure is refused from this many pixels painted out of the asset's order */
export const ORDER_LIMIT = 12

const n = (v: unknown) => (typeof v === 'number' ? v : 0)

/** the asset library's markup by id, or an empty map without the library */
export function libraryAssets(dir = LIBRARY_DIR): Map<string, string> {
  const out = new Map<string, string>()
  if (!existsSync(dir)) return out
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const { assets } = JSON.parse(readFileSync(join(dir, f), 'utf8')) as {
      assets: Record<string, string>
    }
    for (const [id, svg] of Object.entries(assets)) out.set(id, svg)
  }
  return out
}

/** the asset as the converter inserts it at a width; null when it does not convert */
const converted = new Map<string, FigureNode | null>()
function convert(svg: string, width: number): FigureNode | null {
  const key = `${width}:${svg}`
  if (!converted.has(key)) {
    try {
      converted.set(key, assetElements(svg, { width }).group as unknown as FigureNode)
    } catch {
      converted.set(key, null)
    }
    if (converted.size > 400) converted.delete(converted.keys().next().value!)
  }
  return converted.get(key) ?? null
}

/** per axis, the least-squares line from the asset's pivots to the template's (in % of the box) */
function pivotFit(asset: FigureNode, t: FigureNode): [[number, number], [number, number]] {
  const a = asset.assetRig?.bones ?? {}
  const pairs = Object.entries(t.assetRig?.bones ?? {})
    .map(([k, v]) => [a[k]?.pivot, v.pivot] as const)
    .filter(
      (p): p is readonly [[number, number], [number, number]] =>
        p[0]?.length === 2 && p[1]?.length === 2,
    )
  const axis = (i: number): [number, number] => {
    if (pairs.length < 3) return [1, 0]
    const mx = pairs.reduce((s, p) => s + p[0][i]!, 0) / pairs.length
    const my = pairs.reduce((s, p) => s + p[1][i]!, 0) / pairs.length
    let sxy = 0
    let sxx = 0
    for (const p of pairs) {
      sxy += (p[0][i]! - mx) * (p[1][i]! - my)
      sxx += (p[0][i]! - mx) ** 2
    }
    const k = sxx ? sxy / sxx : 1
    return [k, my - k * mx]
  }
  return [axis(0), axis(1)]
}

export interface FigureReport {
  template: string
  group: string
  asset: string
  /** template pieces, and those no asset piece matches (then nothing else is checked) */
  pieces: number
  unmatched: number
  /** pixels where another shape shows than in the asset's order, and their share of the figure */
  orderPx: number
  order: number
  /** the shape painted under the other where the asset paints it over, most pixels first */
  pairs: { under: string; over: string; px: number }[]
  /** share of the figure's silhouette outside the asset's (a moved, stretched or extra shape) */
  shape: number
  /** share of the asset's silhouette the figure does not draw (a part left out on purpose, often) */
  missing: number
}

interface Matched {
  g: FigureNode
  leaves: FigureLeaf[]
  /** per template leaf, per piece: the asset's paint order of its match (leaf, piece) */
  keys: [number, number][][]
  W: number
  H: number
}

/** a figure matched to its asset piece by piece, or the number of pieces that do not match */
function matchFigure(
  g: FigureNode,
  svg: string,
): { m: Matched; asset: FigureLeaf[]; fit: (x: number, y: number) => [number, number] } | number {
  const W = n(g.width) || 1
  const H = n(g.height) || 1
  const asset = convert(svg, W)
  const leaves = figureLeaves(g)
  if (!asset || !leaves.length) return -1
  const aw = n(asset.width) || 1
  const ah = n(asset.height) || 1
  const [[kx, bx], [ky, by]] = pivotFit(asset, g)
  // an asset point (its units) in the template figure's units
  const fit = (x: number, y: number): [number, number] => [
    ((kx * (x / aw) * 100 + bx) / 100) * W,
    ((ky * (y / ah) * 100 + by) / 100) * H,
  ]
  const mine = figureLeaves(asset)
  const at: { key: [number, number]; box: Box }[] = []
  mine.forEach((leaf, li) =>
    leaf.pieces.forEach((p, pi) => {
      const [x0, y0, x1, y1] = polyBox(p)
      const [a, b] = fit(x0, y0)
      const [c, d] = fit(x1, y1)
      at.push({
        key: [li, pi],
        box: [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)],
      })
    }),
  )
  const tol = (TOLERANCE / 100) * H
  at.sort((a, b) => a.box[0] - b.box[0])
  // every asset piece within the tolerance, nearest first
  const near = (q: Box) => {
    let lo = 0
    let hi = at.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (at[mid]!.box[0] < q[0] - tol) lo = mid + 1
      else hi = mid
    }
    const out: { key: [number, number]; d: number }[] = []
    for (let i = lo; i < at.length && at[i]!.box[0] <= q[0] + tol; i++) {
      const b = at[i]!.box
      const d = Math.max(
        Math.abs(b[0] - q[0]),
        Math.abs(b[1] - q[1]),
        Math.abs(b[2] - q[2]),
        Math.abs(b[3] - q[3]),
      )
      if (d <= tol) out.push({ key: at[i]!.key, d })
    }
    return out.sort((x, y) => x.d - y.d)
  }
  const cands = leaves.map((leaf) => leaf.pieces.map((p) => near(polyBox(p))))
  const unmatched = cands.flat().filter((c) => !c.length).length
  if (unmatched) return unmatched
  // pieces of near-equal boxes are told apart by paint: a recoloured template paints each
  // asset paint one way, so the nearest piece whose asset paint the figure mostly paints
  // like this piece wins
  const votes = new Map<string, Map<string, number>>()
  cands.forEach((ps, li) =>
    ps.forEach((c) => {
      const theirs = mine[c[0]!.key[0]]!.paint
      const m = votes.get(theirs) ?? new Map<string, number>()
      m.set(leaves[li]!.paint, (m.get(leaves[li]!.paint) ?? 0) + 1)
      votes.set(theirs, m)
    }),
  )
  const like = (assetPaint: string) =>
    [...(votes.get(assetPaint) ?? [])].sort((x, y) => y[1] - x[1])[0]?.[0]
  // a side view's near and far limbs share a box and, recoloured, a paint: a piece in a bone
  // group is matched within the asset's same bone first
  const keys = cands.map((ps, li) =>
    ps.map((c) => {
      const bone = leaves[li]!.bone
      const own = bone ? c.filter((x) => mine[x.key[0]]!.bone === bone) : []
      const pool = own.length ? own : c
      return (pool.find((x) => like(mine[x.key[0]]!.paint) === leaves[li]!.paint) ?? pool[0]!).key
    }),
  )
  return { m: { g, leaves, keys, W, H }, asset: mine, fit }
}

/** the figure in its own order and in the asset's: pixels that differ, and which shapes */
function orderDiff({ leaves, keys, W, H }: Matched) {
  const k = RES / Math.max(W, H)
  const [w, h] = [Math.ceil(W * k) + 2, Math.ceil(H * k) + 2]
  const own: Layer[] = leaves.map((l, i) => ({ ...l, label: i }))
  const pieces = leaves
    .flatMap((l, i) => l.pieces.map((p, j) => ({ i, p, key: keys[i]![j]! })))
    .map((x, order) => ({ ...x, order }))
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.order - b.order)
  // neighbouring pieces of one shape are painted together, with its fill rule (a ring's hole)
  const theirs: Layer[] = []
  for (const { i, p } of pieces) {
    const last = theirs.at(-1)
    if (last?.label === i) last.pieces.push(p)
    else theirs.push({ ...leaves[i]!, pieces: [p], label: i })
  }
  const a = raster(own, w, h, k, -1 / k, -1 / k)
  const b = raster(theirs, w, h, k, -1 / k, -1 / k)
  let px = 0
  let area = 0
  const pairs = new Map<string, number>()
  for (let i = 0; i < a.length; i++) {
    if (a[i]! >= 0) area++
    const [x, y] = [a[i]!, b[i]!]
    if (x === y || (x >= 0 && y >= 0 && leaves[x]!.paint === leaves[y]!.paint)) continue
    px++
    if (x >= 0 && y >= 0) {
      const key = `${leaves[y]!.id}\t${leaves[x]!.id}`
      pairs.set(key, (pairs.get(key) ?? 0) + 1)
    }
  }
  return {
    px,
    share: area ? px / area : 0,
    pairs: [...pairs]
      .sort((p, q) => q[1] - p[1])
      .map(([key, c]) => {
        const [under, over] = key.split('\t') as [string, string]
        return { under, over, px: c }
      }),
    k,
    size: [w, h] as const,
    mask: a,
  }
}

/** every library figure of a template (any JSON value), with the asset's markup and its path */
function figuresOf(
  t: unknown,
  assets: Map<string, string>,
): [FigureNode, string, (string | number)[]][] {
  const out: [FigureNode, string, (string | number)[]][] = []
  const visit = (v: unknown, path: (string | number)[]) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, [...path, i]))
    if (!v || typeof v !== 'object') return
    const o = v as FigureNode
    const svg = typeof o.assetId === 'string' ? assets.get(o.assetId) : undefined
    if (o.type === 'group' && svg) return void out.push([o, svg, path])
    for (const [k, x] of Object.entries(o)) if (x && typeof x === 'object') visit(x, [...path, k])
  }
  visit(t, [])
  return out
}

/** one report per library figure of a template */
export function figureReports(t: unknown, assets: Map<string, string>): FigureReport[] {
  const template = String((t as { id?: unknown }).id ?? '')
  return figuresOf(t, assets).map(([g, svg]) => {
    const base = { template, group: String(g.id), asset: String(g.assetId) }
    const pieces = figureLeaves(g).reduce((s, l) => s + l.pieces.length, 0)
    const got = matchFigure(g, svg)
    if (typeof got === 'number')
      return {
        ...base,
        pieces,
        unmatched: Math.max(got, 0),
        orderPx: 0,
        order: 0,
        pairs: [],
        shape: 1,
        missing: 0,
      }
    const d = orderDiff(got.m)
    // the silhouette against the asset's, both drawn into the figure's grid
    const placed: Layer[] = got.asset.map((l, i) => ({
      ...l,
      label: i,
      pieces: l.pieces.map((p) => {
        const pts = p.x.map((x, j) => got.fit(x, p.y[j]!))
        return { x: pts.map((q) => q[0]), y: pts.map((q) => q[1]), closed: p.closed }
      }),
    }))
    const [w, h] = d.size
    const b = raster(placed, w, h, d.k, -1 / d.k, -1 / d.k)
    const count = { mine: 0, theirs: 0, extra: 0, missing: 0 }
    for (let i = 0; i < b.length; i++) {
      const [x, y] = [d.mask[i]! >= 0, b[i]! >= 0]
      if (x) count.mine++
      if (y) count.theirs++
      if (x && !y) count.extra++
      if (y && !x) count.missing++
    }
    return {
      ...base,
      pieces,
      unmatched: 0,
      orderPx: d.px,
      order: d.share,
      pairs: d.pairs.slice(0, 5),
      shape: count.mine ? count.extra / count.mine : 0,
      missing: count.theirs ? count.missing / count.theirs : 0,
    }
  })
}

/** figures whose order differs from the asset's on purpose, by template and group, with why */
const ACCEPTED = JSON.parse(
  readFileSync(fileURLToPath(new URL('./figure-accepted.json', import.meta.url)), 'utf8'),
) as Record<string, Record<string, string>>

/** the validator's message for each figure painted out of its asset's order */
export function figureProblems(t: unknown, assets: Map<string, string>): string[] {
  if (!assets.size) return []
  return figureReports(t, assets)
    .filter((r) => r.orderPx >= ORDER_LIMIT && !ACCEPTED[r.template]?.[r.group])
    .map((r) => {
      const p = r.pairs[0]
      const worst = p
        ? `shape ${p.under} paints under shape ${p.over} (${p.px} px), which the asset paints over it`
        : `${r.orderPx} px differ`
      return `group ${r.group} (${r.asset}): painted out of the asset's order: ${worst}; run bun tools/figure-check.ts --write ${r.template}`
    })
}

/** a figure's pieces put back in the asset's order and joined again; false when it cannot be */
function reorder(g: FigureNode, svg: string, taken: Set<string>): boolean {
  const kids = g.children ?? []
  if (!kids.length) return false
  const got = matchFigure(g, svg)
  if (typeof got === 'number') return false
  const { leaves, keys } = got.m
  type Unit = { key: [number, number]; order: number; el: FigureNode; src: string }
  const units: Unit[] = []
  let order = 0
  for (const [ti, c] of kids.entries()) {
    const mine = leaves.flatMap((l, li) => (l.top === ti ? keys[li]!.map((k) => k) : []))
    if (
      c.type !== 'shape' ||
      typeof c.path !== 'string' ||
      n(c.rotation) ||
      c.flipH ||
      c.flipV ||
      c.opacity === 0
    ) {
      // a group, a turned shape or one hidden at rest moves as one, where its first piece belongs
      const key = mine.sort((a, b) => a[0] - b[0] || a[1] - b[1])[0] ??
        units.at(-1)?.key ?? [-1, -1]
      units.push({ key, order: order++, el: c, src: String(c.id) })
      continue
    }
    const d = parentPath(c)
    const parts = d.split(/(?=M)/).filter((s) => s.trim())
    if (parts.length !== mine.length || parts.length < 2) {
      units.push({ key: mine[0] ?? [-1, -1], order: order++, el: c, src: String(c.id) })
      continue
    }
    for (const [j, part] of parts.entries()) {
      const nums = (part.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number)
      const xs = nums.filter((_, i) => i % 2 === 0)
      const ys = nums.filter((_, i) => i % 2 === 1)
      const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
      const [w, h] = [Math.max(1, Math.max(...xs) - x0), Math.max(1, Math.max(...ys) - y0)]
      const r2 = (v: number) => Math.round(v * 100) / 100
      const el = {
        ...c,
        x: r2(x0),
        y: r2(y0),
        width: r2(w),
        height: r2(h),
        path: ownPath(part.trim(), x0, y0, w, h),
      }
      units.push({ key: mine[j]!, order: order++, el, src: String(c.id) })
    }
  }
  units.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.order - b.order)
  const src = new Map<FigureNode, string>(units.map((u) => [u.el, u.src]))
  const merged = mergeAllByStyle(units.map((u) => u.el))
  const used = new Set<string>()
  g.children = merged.map((el) => {
    const s = src.get(el) ?? String(el.id)
    let id = s
    for (let i = 2; used.has(id) || (id !== s && taken.has(id)); i++) id = `${s}-${i}`
    used.add(id)
    taken.add(id)
    // joined pieces that overlap and run opposite ways would leave a hole (fix-winding.ts)
    const joined = typeof el.path === 'string' && !src.has(el)
    const path = joined
      ? unitedWinding(el.path as string, el.fillRule === 'evenodd' ? 'evenodd' : undefined)
      : el.path
    return { ...el, id, ...(joined ? { path } : {}) }
  })
  return true
}

/** every figure of a template put back in its asset's order where it is out of it: their paths */
export function fixFigureOrder(t: unknown, assets: Map<string, string>): (string | number)[][] {
  const taken = new Set<string>()
  const ids = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(ids)
    if (!v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    if (typeof o.id === 'string') taken.add(o.id)
    for (const x of Object.values(o)) if (x && typeof x === 'object') ids(x)
  }
  ids(t)
  const fixed: (string | number)[][] = []
  const template = String((t as { id?: unknown }).id ?? '')
  for (const [g, svg, path] of figuresOf(t, assets)) {
    const [r] = figureReports({ id: template, pages: [{ elements: [g] }] }, assets)
    if (!r || r.orderPx < ORDER_LIMIT) continue
    const before = structuredClone(g.children)
    if (!reorder(g, svg, taken)) continue
    const [after] = figureReports({ id: template, pages: [{ elements: [g] }] }, assets)
    if (after && after.orderPx < r.orderPx) fixed.push([...path, 'children'])
    else g.children = before
  }
  return fixed
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const reportAt = args.indexOf('--report')
  const reportFile = reportAt >= 0 ? args[reportAt + 1] : undefined
  const ids = args.filter((a, i) => !a.startsWith('--') && (reportAt < 0 || i !== reportAt + 1))
  const write = args.includes('--write')
  const assets = libraryAssets()
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  let bad = 0
  const all: FigureReport[] = []
  for (const f of assets.size ? files : []) {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    if (!text.includes('"assetId"')) continue
    const t = JSON.parse(text)
    const id = f.slice(0, -5)
    if (write && !FIGURE_PENDING.has(id)) {
      const fixed = fixFigureOrder(t, assets)
      if (fixed.length) {
        const out = fixed.reduce((s, p) => setAt(s, p, valueAt(t, p)), text)
        writeFileSync(join(TEMPLATES_DIR, f), out)
        console.log(`${f}: ${fixed.length} figure(s) put back in their asset's order`)
      }
    }
    if (reportFile) all.push(...figureReports(t, assets))
    else if (!write && !FIGURE_PENDING.has(id)) {
      const problems = figureProblems(t, assets)
      for (const p of problems) console.log(`${f}: ${p}`)
      if (problems.length) bad++
    }
  }
  if (reportFile) {
    all.sort((a, b) => b.orderPx - a.orderPx || b.shape - a.shape)
    writeFileSync(reportFile, `${JSON.stringify(all, null, 1)}\n`)
    console.log(
      `${all.length} figures, ${all.filter((r) => r.orderPx >= ORDER_LIMIT).length} out of order`,
    )
  }
  process.exitCode = bad ? 1 : 0
}
