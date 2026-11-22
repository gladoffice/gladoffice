// SPDX-License-Identifier: MIT
// Hair over the face (docs/spec/svg-asset-library.md, 13): a generator that joins every shape
// of one style of a still figure into one path puts it where the style first appears, so the
// grandmother's hair (joined with her near shoe, the same grey) went under her face in
// video-flu-jabs-are-in-g35250. Each library asset group of a template is matched piece by
// piece to the asset as the converter inserts it; a hair piece the asset paints over an
// overlapping skin piece of its bone must not be in a shape painted before that skin's shape.
// The check needs the git-ignored asset library (apps/svg/library); without it nothing is checked.
// usage: bun tools/hair-order.ts --check [ids...]
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { absoluteCommands } from '@gladoffice/artboard/utils/pathCommands'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))
const LIBRARY_DIR = fileURLToPath(new URL('../../../apps/svg/library/bundles', import.meta.url))

/** templates waiting for a re-cast that replaces the figure (owner, 2026-11-22, SW2) */
export const HAIR_ORDER_PENDING = new Set(['video-year-end-thank-you-g35357'])

const HAIR = /^(hair|beard|mane)(\.|$)/
const SKIN = 'skin'
/** how far a template piece may sit from its asset piece, in % of the figure's height */
const TOLERANCE = 2

type Box = [number, number, number, number]
interface Node {
  id?: unknown
  type?: unknown
  name?: unknown
  path?: unknown
  x?: unknown
  y?: unknown
  width?: unknown
  height?: unknown
  rotation?: unknown
  flipX?: unknown
  flipY?: unknown
  swatch?: { fill?: unknown }
  assetId?: unknown
  assetRig?: { bones?: Record<string, { pivot?: number[] }> }
  children?: Node[]
}
interface Leaf {
  id: string
  /** the bone group it was drawn in (the asset side), and its fill's swatch */
  bone?: string
  swatch?: string
  /** control-point boxes of its pieces, in % of the figure's box */
  pieces: Box[]
}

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

/** a figure's shapes in paint order with their pieces in % of its box; null if a part is turned */
function leavesOf(g: Node): Leaf[] | null {
  const out: Leaf[] = []
  const W = n(g.width) || 1
  const H = n(g.height) || 1
  const walk = (node: Node, ox: number, oy: number, bone?: string): boolean => {
    for (const c of node.children ?? []) {
      if (n(c.rotation) || c.flipX || c.flipY) return false
      const x = ox + n(c.x)
      const y = oy + n(c.y)
      if (c.type === 'group') {
        if (!walk(c, x, y, typeof c.name === 'string' ? c.name : bone)) return false
        continue
      }
      if (typeof c.path !== 'string') continue
      const w = n(c.width)
      const h = n(c.height)
      const pieces: Box[] = []
      let pts: number[] = []
      const close = () => {
        if (!pts.length) return
        const xs = pts.filter((_, i) => i % 2 === 0)
        const ys = pts.filter((_, i) => i % 2 === 1)
        pieces.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
        pts = []
      }
      for (const cmd of absoluteCommands(c.path)) {
        if (cmd.op === 'M') close()
        for (let i = 0; i < cmd.pts.length; i += 2)
          pts.push(
            ((x + (cmd.pts[i]! * w) / 100) / W) * 100,
            ((y + (cmd.pts[i + 1]! * h) / 100) / H) * 100,
          )
      }
      close()
      const swatch = typeof c.swatch?.fill === 'string' ? c.swatch.fill : undefined
      out.push({ id: String(c.id), bone, swatch, pieces })
    }
    return true
  }
  return walk(g, 0, 0) ? out : null
}

/** the least-squares line from the asset's pivots to the template's, per axis (identity without a rig) */
function pivotFit(asset: Node, t: Node): (b: Box) => Box {
  const a = asset.assetRig?.bones ?? {}
  const pairs = Object.entries(t.assetRig?.bones ?? {})
    .map(([k, v]) => [a[k]?.pivot, v.pivot] as const)
    .filter((p): p is readonly [number[], number[]] => p[0]?.length === 2 && p[1]?.length === 2)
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
  const [kx, bx] = axis(0)
  const [ky, by] = axis(1)
  return ([x0, y0, x1, y1]) => [
    Math.min(kx * x0 + bx, kx * x1 + bx),
    ky * y0 + by,
    Math.max(kx * x0 + bx, kx * x1 + bx),
    ky * y1 + by,
  ]
}

const meets = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const union = (bs: Box[]): Box => [
  Math.min(...bs.map((b) => b[0])),
  Math.min(...bs.map((b) => b[1])),
  Math.max(...bs.map((b) => b[2])),
  Math.max(...bs.map((b) => b[3])),
]

/** the asset as the converter inserts it, and its shapes; null when it does not convert */
const converted = new Map<string, { asset: Node; mine: Leaf[] | null } | null>()
function convert(svg: string) {
  if (!converted.has(svg)) {
    try {
      const asset = assetElements(svg, { width: 1000 }).group as unknown as Node
      converted.set(svg, { asset, mine: leavesOf(asset) })
    } catch {
      converted.set(svg, null)
    }
  }
  return converted.get(svg)
}

/** one figure's problems: [hair shape, skin shape] pairs painted the wrong way round */
function figureProblems(g: Node, svg: string): [string, string][] {
  const { asset, mine } = convert(svg) ?? {}
  const theirs = leavesOf(g)
  if (!asset || !mine || !theirs?.length) return []
  // the hair pieces the asset paints over an overlapping skin piece of the same bone
  const pairs: [number, number][] = []
  mine.forEach((h, j) => {
    if (!h.swatch || !HAIR.test(h.swatch) || !h.pieces.length) return
    for (let i = 0; i < j; i++) {
      const s = mine[i]!
      if (s.swatch === SKIN && s.bone === h.bone && s.pieces.length)
        if (meets(union(s.pieces), union(h.pieces))) pairs.push([i, j])
    }
  })
  if (!pairs.length) return []
  // every template piece lands on its nearest asset piece, or the figure is not this asset
  const place = pivotFit(asset, g)
  const at = mine.flatMap((leaf, li) => leaf.pieces.map((b) => ({ li, box: place(b) })))
  const leafOf = mine.map(() => new Set<number>())
  for (const [ti, leaf] of theirs.entries())
    for (const q of leaf.pieces) {
      let best = -1
      let d = Infinity
      for (const [k, p] of at.entries()) {
        const e = Math.max(...p.box.map((v, i) => Math.abs(v - q[i]!)))
        if (e < d) [best, d] = [k, e]
      }
      if (best < 0 || d > TOLERANCE) return []
      leafOf[at[best]!.li]!.add(ti)
    }
  const out = new Map<string, [string, string]>()
  for (const [s, h] of pairs) {
    const [ls, lh] = [[...leafOf[s]!], [...leafOf[h]!]]
    if (ls.length !== 1 || lh.length !== 1 || lh[0]! >= ls[0]!) continue
    const pair: [string, string] = [theirs[lh[0]!]!.id, theirs[ls[0]!]!.id]
    out.set(pair.join(), pair)
  }
  return [...out.values()]
}

/** the validator's message for each figure whose hair paints under its face */
export function hairOrderProblems(t: unknown, assets: Map<string, string>): string[] {
  if (!assets.size) return []
  const out: string[] = []
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit)
    if (!v || typeof v !== 'object') return
    const o = v as Node
    const svg = typeof o.assetId === 'string' ? assets.get(o.assetId) : undefined
    if (o.type === 'group' && svg) {
      for (const [hair, skin] of figureProblems(o, svg))
        out.push(
          `group ${String(o.id)} (${String(o.assetId)}): shape ${hair} paints hair under the face (shape ${skin}), which the asset paints over it; move the head's hair pieces into a shape of the same style and box right after ${skin}`,
        )
      return
    }
    for (const x of Object.values(o)) if (x && typeof x === 'object') visit(x)
  }
  visit(t)
  return out
}

if (import.meta.main) {
  const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const assets = libraryAssets()
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  let bad = 0
  for (const f of assets.size ? files : []) {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    if (!text.includes('"assetId"') || HAIR_ORDER_PENDING.has(f.slice(0, -5))) continue
    const problems = hairOrderProblems(JSON.parse(text), assets)
    for (const p of problems) console.log(`${f}: ${p}`)
    if (problems.length) bad++
  }
  process.exitCode = bad ? 1 : 0
}
