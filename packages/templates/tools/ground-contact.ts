// SPDX-License-Identifier: MIT
// Standing on the ground (docs/spec/svg-asset-library.md, 13, Standing on the ground; owner,
// 2026-11-22): people, animals, vehicles and furniture in the video templates looked as if they
// floated. Each standing library figure gets a soft contact shadow under its feet, wheels or
// legs: two flat ellipses, the colour of the surface it stands on darkened, placed just before
// the figure in its parent (so it moves with whatever carries the figure) and following the
// figure's own motion sideways only (a jump leaves the shadow on the ground). A figure with
// no surface under its feet is reported, and gets a floor line at its feet across the scene.
// Shadows are document content: colours come from the scene, never from the chrome tokens.
// usage: bun tools/ground-contact.ts [--write | --report <file.json>] [--variant a|b|c] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { libraryAssets } from './figure-check'
import { figureLeaves, type FigureNode } from './lib/figure-raster'
import { FIGURE_PENDING } from './lib/figure-pending.mjs'
import { insertBefore } from './lib/json-text-edit.mjs'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))

/** the shadow's look: [width factor, opacity] per ellipse, outer first; height = width × FLAT */
export const VARIANTS = {
  // two soft layers: a wide faint one and a narrow darker core
  a: [
    [1.15, 0.12],
    [0.7, 0.16],
  ],
  // one flat ellipse
  b: [[1.05, 0.22]],
  // three layers, softer and a little wider
  c: [
    [1.3, 0.07],
    [0.95, 0.09],
    [0.6, 0.12],
  ],
} as const
export type Variant = keyof typeof VARIANTS
/** the shadow's height for its width */
const FLAT = 0.13
/** how much darker than the surface the shadow is (its colour × DARK) */
const DARK = 0.45
/** the suffix of a shadow's id, after its figure's */
export const SHADOW = '-cs'
export const FLOOR = '-floor-line'

interface Meta {
  category?: string
  style?: string
  size?: { class?: string }
}
/** the library's metadata by asset id */
export function libraryMeta(assets: Map<string, string>): Map<string, Meta> {
  const out = new Map<string, Meta>()
  for (const [id, svg] of assets) {
    const m = /<gladoffice:asset[^>]*>(\{.*?\})<\/gladoffice:asset>/s.exec(svg)
    if (!m) continue
    try {
      out.set(id, JSON.parse(m[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')) as Meta)
    } catch {
      // an asset whose metadata does not parse is not one that stands
    }
  }
  return out
}

const STANDING_OBJECTS = new Set([
  'chair',
  'sofa',
  'table',
  'storage',
  'street-furniture',
  'lamp-floor',
  'tool-large',
  'furniture-low',
  'appliance',
  'bin',
  'chest',
  'potted-plant',
])
const STANDING_VEHICLES = new Set(['car', 'bus', 'van', 'bicycle', 'train'])
/** whether an asset stands on the ground: people, animals, wheeled vehicles, furniture */
export function stands(m: Meta | undefined): boolean {
  if (!m || m.style === 'pixel') return false
  const c = m.size?.class ?? ''
  if (m.category === 'people') return true
  if (m.category === 'animals') return !!c
  if (m.category === 'vehicles') return STANDING_VEHICLES.has(c)
  if (m.category === 'objects' || m.category === 'nature') return STANDING_OBJECTS.has(c)
  return false
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
type El = FigureNode & { id: string }
interface Placed {
  el: El
  /** its parent's children, its index there, and its offset on the page (motion at rest) */
  siblings: El[]
  index: number
  ox: number
  oy: number
  /** the elements that carry it, outermost first */
  carriers: { el: El; ox: number; oy: number }[]
  /** its place in the page's paint order */
  order: number
}

/** every element of a page, in paint order, with where it sits */
function placed(elements: El[]): Placed[] {
  const out: Placed[] = []
  const walk = (els: El[], ox: number, oy: number, carriers: Placed['carriers']) => {
    for (const [index, el] of els.entries()) {
      out.push({ el, siblings: els, index, ox, oy, carriers, order: out.length })
      if (el.type === 'group' && !el.assetId && el.children)
        walk(el.children as El[], ox + n(el.x), oy + n(el.y), [...carriers, { el, ox, oy }])
    }
  }
  walk(elements, 0, 0, [])
  return out
}

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i
/** a colour darkened towards black by `k` (0 black, 1 itself), as #rrggbb */
export function darker(colour: string, k: number): string {
  const m = HEX.exec(colour.trim())
  if (!m) return '#3a3a3a'
  const c = [0, 2, 4].map((i) => Math.round(parseInt(m[1]!.slice(i, i + 2), 16) * k))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function inside(px: number, py: number, xs: number[], ys: number[]): boolean {
  let wind = 0
  for (let i = 0; i < xs.length; i++) {
    const j = (i + 1) % xs.length
    const [ax, ay, bx, by] = [xs[i]!, ys[i]!, xs[j]!, ys[j]!]
    if (ay <= py ? by > py : by <= py) {
      const x = ax + ((py - ay) / (by - ay)) * (bx - ax)
      if (x > px) wind += ay <= py ? 1 : -1
    }
  }
  return wind !== 0
}

/** the colour of what is painted at a point before `limit` in paint order, and its element */
function surfaceAt(all: Placed[], limit: number, x: number, y: number) {
  for (let i = limit - 1; i >= 0; i--) {
    const p = all[i]!
    const e = p.el
    if (e.hidden || n(e.rotation)) continue
    const [ex, ey] = [p.ox + n(e.x), p.oy + n(e.y)]
    if (x < ex || y < ey || x > ex + n(e.width) || y > ey + n(e.height)) continue
    if (
      e.type === 'shape' &&
      typeof e.fill === 'string' &&
      HEX.test(e.fill) &&
      n(e.opacity ?? 1) > 0.5
    )
      return { colour: e.fill, el: p, top: ey }
    if (e.type === 'group' && e.assetId) {
      const leaves = figureLeaves(e)
      for (let k = leaves.length - 1; k >= 0; k--) {
        const l = leaves[k]!
        const fill = JSON.parse(l.paint)[0]
        if (typeof fill !== 'string' || !HEX.test(fill)) continue
        if (l.pieces.some((q) => inside(x - ex, y - ey, q.x, q.y)))
          return { colour: fill, el: p, top: NaN }
      }
    }
  }
  return null
}

export interface Contact {
  template: string
  page: number
  figure: string
  asset: string
  /** the surface under the feet, its colour, or none */
  surface: string | null
  /** what was added */
  added: string[]
}

/** a keyframes list without its vertical and turning moves (the shadow stays on the ground) */
function sideways(kf: unknown): unknown {
  const list = typeof kf === 'string' ? (JSON.parse(kf) as Record<string, unknown>[]) : kf
  if (!Array.isArray(list)) return kf
  const out = list.map((k) => {
    const {
      y: _y,
      rotate: _rotate,
      skewX: _skewX,
      skewY: _skewY,
      rx: _rx,
      ry: _ry,
      ...rest
    } = k as Record<string, unknown>
    return rest
  })
  return typeof kf === 'string' ? JSON.stringify(out) : out
}
function shadowMotion(fig: El): Partial<El> {
  const out: Partial<El> = {}
  const copy = (a: unknown) => {
    const m = a as { effect?: string; params?: Record<string, unknown> }
    if (m?.effect !== 'keyframes' || !m.params?.kf) return structuredClone(a)
    return { ...structuredClone(m), params: { ...m.params, kf: sideways(m.params.kf) } }
  }
  if (fig.animation) out.animation = copy(fig.animation)
  if (Array.isArray(fig.animations)) out.animations = fig.animations.map(copy)
  if (fig.time) out.time = structuredClone(fig.time)
  return out
}

/** the shadow shapes for a standing figure */
export function shadowFor(fig: El, colour: string, variant: Variant): El[] | null {
  const leaves = figureLeaves(fig)
  const W = n(fig.width)
  const H = n(fig.height)
  if (!leaves.length || !W || !H) return null
  let bottom = -Infinity
  for (const l of leaves)
    for (const p of l.pieces) for (const y of p.y) bottom = Math.max(bottom, y)
  let [x0, x1] = [Infinity, -Infinity]
  for (const l of leaves)
    for (const p of l.pieces)
      p.y.forEach((y, i) => {
        if (y >= bottom - 0.03 * H) [x0, x1] = [Math.min(x0, p.x[i]!), Math.max(x1, p.x[i]!)]
      })
  const foot = Math.max(x1 - x0, 0.3 * W)
  const cx = n(fig.x) + (x0 + x1) / 2
  const motion = shadowMotion(fig)
  return VARIANTS[variant].map(([k, opacity], i) => {
    const w = foot * k
    const h = Math.max(3, w * FLAT)
    const r2 = (v: number) => Math.round(v * 100) / 100
    return {
      id: `${fig.id}${SHADOW}${i ? i + 1 : ''}`,
      deco: 'drawing',
      type: 'shape',
      shapeId: 'circle',
      x: r2(cx - w / 2),
      y: r2(n(fig.y) + bottom - h * 0.55),
      width: r2(w),
      height: r2(h),
      rotation: 0,
      opacity,
      fill: darker(colour, DARK),
      strokeWidth: 0,
      ...motion,
    } as El
  })
}

/** the elements `addContacts` created, for `withInserted` */
const INSERTED = new WeakSet<El>()

/** every standing figure of a template given its contact shadow (and a floor where none is) */
export function addContacts(
  t: {
    id?: unknown
    width?: unknown
    height?: unknown
    pages?: { elements: El[]; background?: unknown }[]
  },
  meta: Map<string, Meta>,
  variant: Variant = 'a',
): Contact[] {
  const out: Contact[] = []
  const PW = n(t.width) || 1920
  const PH = n(t.height) || 1080
  // every id the template uses, inside library figures too: a new element never takes one
  const ids = new Set<unknown>()
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(collect)
    if (!v || typeof v !== 'object') return
    if (typeof (v as El).id === 'string') ids.add((v as El).id)
    Object.values(v).forEach(collect)
  }
  collect(t.pages)
  for (const [pi, page] of (t.pages ?? []).entries()) {
    const figures = placed(page.elements).filter(
      (p) =>
        p.el.type === 'group' && typeof p.el.assetId === 'string' && stands(meta.get(p.el.assetId)),
    )
    for (const fp of figures) {
      const fig = fp.el
      if (ids.has(`${fig.id}${SHADOW}`)) continue
      const all = placed(page.elements)
      const now = all.find((p) => p.el === fig)!
      const leaves = figureLeaves(fig)
      let bottom = -Infinity
      for (const l of leaves)
        for (const p of l.pieces) for (const y of p.y) bottom = Math.max(bottom, y)
      if (!Number.isFinite(bottom)) continue
      const fx = now.ox + n(fig.x) + n(fig.width) / 2
      const fy = now.oy + n(fig.y) + bottom
      const surface = surfaceAt(all, now.order, fx, fy + 1)
      const bg = typeof page.background === 'string' ? page.background : '#e6e6e6'
      const colour = surface?.colour ?? bg
      const contact: Contact = {
        template: String(t.id),
        page: pi + 1,
        figure: fig.id,
        asset: String(fig.assetId),
        surface: surface ? surface.colour : null,
        added: [],
      }
      const shadows = shadowFor(fig, colour, variant)
      if (!shadows || shadows.some((sh) => ids.has(sh.id))) continue
      // feet below or beside the page as it rests (a crowd cut off at the bottom): nothing to
      // ground, and the validator refuses an element entirely off the page
      const s0 = shadows[0]!
      const [sx, sy] = [now.ox + n(s0.x), now.oy + n(s0.y)]
      if (sx > PW || sy > PH || sx + n(s0.width) < 0 || sy + n(s0.height) < 0) continue
      now.siblings.splice(now.index, 0, ...shadows)
      for (const sh of shadows) INSERTED.add(sh)
      contact.added.push(...shadows.map((s) => s.id))
      for (const sh of shadows) ids.add(sh.id)
      // nothing under the feet but the page: a floor line across the scene at the feet, in
      // the scene-wide group that carries the figure, under the figure and its shadow
      const id = `${fig.id}${FLOOR}`
      if (!surface && !ids.has(id)) {
        const carrier = [...now.carriers].reverse().find((c) => n(c.el.width) >= PW)
        const holder = carrier ? (carrier.el.children as El[]) : page.elements
        const [hx, hy] = carrier
          ? [carrier.ox + n(carrier.el.x), carrier.oy + n(carrier.el.y)]
          : [0, 0]
        const lw = Math.max(2, Math.round(n(t.height) * 0.003))
        const under = holder.findIndex(
          (e) => e.id === shadows[0]!.id || e === fig || now.carriers.some((c) => c.el === e),
        )
        const line = {
          id,
          deco: 'drawing',
          type: 'shape',
          shapeId: 'rect',
          x: -PW - hx,
          y: Math.round((fy - hy) * 100) / 100,
          width: PW * 3,
          height: lw,
          rotation: 0,
          opacity: 1,
          fill: darker(bg, 0.8),
          strokeWidth: 0,
        } as El
        holder.splice(Math.max(0, under), 0, line)
        INSERTED.add(line)
        contact.added.push(id)
        ids.add(id)
      }
      out.push(contact)
    }
  }
  return out
}

type Path = (string | number)[]
const before = (a: Path, b: Path) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i])
      return typeof a[i] === 'number' ? (a[i] as number) < (b[i] as number) : a[i]! < b[i]!
  return a.length < b.length
}
/**
 * the template text with the elements `addContacts` put into `t` written in (known by
 * identity, never by id), every other byte as it was
 */
export function withInserted(text: string, t: { pages: { elements: El[] }[] }): string {
  const edits: { path: Path; values: El[] }[] = []
  // each new element goes in before the next element that was there; paths are the old ones
  const walk = (els: El[], path: Path) => {
    let fresh = 0
    let waiting: El[] = []
    els.forEach((e, i) => {
      if (INSERTED.has(e)) {
        waiting.push(e)
        fresh++
        return
      }
      const old = [...path, i - fresh]
      if (waiting.length) edits.push({ path: old, values: waiting })
      waiting = []
      if (e.children && !e.assetId) walk(e.children as El[], [...old, 'children'])
    })
  }
  t.pages.forEach((p, i) => walk(p.elements, ['pages', i, 'elements']))
  edits.sort((a, b) => (before(a.path, b.path) ? 1 : -1))
  return edits.reduce((s, e) => insertBefore(s, e.path, e.values), text)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const opt = (k: string) => {
    const i = args.indexOf(k)
    return i >= 0 ? args.splice(i, 2)[1] : undefined
  }
  const report = opt('--report')
  const variant = (opt('--variant') ?? 'a') as Variant
  const write = args.includes('--write')
  const ids = args.filter((a) => !a.startsWith('--'))
  const meta = libraryMeta(libraryAssets())
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const all: Contact[] = []
  for (const f of meta.size ? files : []) {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    if (!text.includes('"assetId"')) continue
    const t = JSON.parse(text)
    const pending = FIGURE_PENDING.has(t.id)
    const contacts = addContacts(t, meta, variant)
    all.push(...contacts.map((c) => (pending ? { ...c, added: [] } : c)))
    if (write && !pending && contacts.some((c) => c.added.length)) {
      const out = withInserted(text, t)
      // the written template's ids stay unique
      const seen = new Set<string>()
      const twice = new Set<string>()
      JSON.stringify(JSON.parse(out), (k, v) => {
        if (k === 'id' && typeof v === 'string') (seen.has(v) ? twice : seen).add(v)
        return v
      })
      const clash = contacts.flatMap((c) => c.added).filter((id) => twice.has(id))
      if (clash.length) throw new Error(`${f}: ids would repeat (${clash.join(', ')}); not written`)
      writeFileSync(join(TEMPLATES_DIR, f), out)
    }
  }
  if (report) writeFileSync(report, `${JSON.stringify(all, null, 1)}\n`)
  const bare = all.filter((c) => !c.surface).length
  console.log(`${all.length} standing figure(s), ${bare} with nothing under their feet`)
}
