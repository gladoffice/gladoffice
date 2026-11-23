// SPDX-License-Identifier: MIT
// Limbs in motion (docs/spec/svg-asset-library.md, 13, Limbs in motion): every animated
// humanoid library figure of a template is sampled over its run and each moment is measured in
// the figure's own units (a side view faces +x there, whatever mirrors it outside): a joint
// bent backwards (an elbow or knee past straight the wrong way), a joint pulled apart (the
// child's pivot away from where its parent carries it: a stretched limb, a hand off its held
// prop), a held prop (an `x-` bone on a hand) turned far from its rest, a hand scaled down or
// hidden behind the body where the asset shows it, and neighbouring keyframes of one bone
// that turn it by more than JUMP degrees. A report, ranked; nothing is refused.
// `--write` keeps held props that hang or hold something (a tote, a cup) upright as the hand
// turns (`uprightProps`); every other hit is for the owner to judge.
// usage: bun tools/arm-scan.ts [--report <file.json>] [--write] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { keyframesAt, parseKeyframes } from '@gladoffice/artboard/animation/effects/keyframes'
import { libraryAssets } from './figure-check'
import { FIGURE_PENDING } from './lib/figure-pending.mjs'
import { setAt, valueAt } from './lib/json-text-edit.mjs'
import { apply, figureLeaves, mul, raster, type Affine, type FigureNode } from './lib/figure-raster'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))

/** degrees a joint may bend the wrong way before it counts as bent backwards */
export const BACKWARDS = 15
/** a joint pulled apart by more than this share of the figure's height */
export const GAP = 0.03
/** a held prop turned by more than this from its rest (degrees) */
export const PROP_TILT = 35
/** neighbouring keyframes turning one bone by more than this (degrees) */
export const JUMP = 60
/** a hand drawn at less than this scale */
export const SHRUNK = 0.85
/** samples across the figure's run, besides its keyframes */
const SAMPLES = 48

export interface LimbHit {
  template: string
  group: string
  asset: string
  kind: 'backwards' | 'gap' | 'prop-tilt' | 'shrunk' | 'hidden' | 'jump'
  bone: string
  /** ms on the figure's run where it is worst */
  at: number
  /** degrees, share of the height, scale or share of the run, by kind */
  value: number
  /** how many of the samples show it */
  share: number
}

interface Motion {
  kf: ReturnType<typeof parseKeyframes>
  delay: number
  duration: number
  /** the turn's origin in the group's own box, % */
  origin: [number, number]
}

const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

function motionOf(c: FigureNode): Motion | null {
  const a = c.animation as
    | {
        effect?: string
        delay?: number
        duration?: number
        params?: { kf?: unknown; origin?: unknown }
      }
    | undefined
  if (!a || a.effect !== 'keyframes' || !a.params?.kf) return null
  const kf = parseKeyframes(a.params.kf)
  if (!kf.length) return null
  const o =
    typeof a.params.origin === 'string' ? a.params.origin.trim().split(/\s+/).map(Number) : null
  const pivot = Array.isArray(c.pivot) ? (c.pivot as number[]) : null
  const origin: [number, number] =
    o?.length === 2 && o.every(Number.isFinite)
      ? [o[0]!, o[1]!]
      : pivot?.length === 2
        ? [pivot[0]!, pivot[1]!]
        : [50, 50]
  return { kf, delay: n(a.delay), duration: Math.max(1, n(a.duration, 1)), origin }
}

/** a child's motion at time t as a transform in the figure's units */
function moved(c: FigureNode, m: Motion | null, t: number): Affine | undefined {
  if (!m) return undefined
  const p = Math.min(1, Math.max(0, (t - m.delay) / m.duration))
  const f = keyframesAt(m.kf, p) as { x?: number; y?: number; rotate?: number; scale?: number }
  const ox = n(c.x) + (m.origin[0] / 100) * n(c.width)
  const oy = n(c.y) + (m.origin[1] / 100) * n(c.height)
  const r = (n(f.rotate) * Math.PI) / 180
  const k = n(f.scale, 1)
  const [cs, sn] = [Math.cos(r) * k, Math.sin(r) * k]
  // move, then turn and scale about the origin
  return mul(
    [1, 0, 0, 1, n(f.x) + ox, n(f.y) + oy],
    mul([cs, sn, -sn, cs, 0, 0], [1, 0, 0, 1, -ox, -oy]),
  )
}

const turnOf = (m: Affine) => (Math.atan2(m[1], m[0]) * 180) / Math.PI
const scaleOf = (m: Affine) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

/** the hits of one animated figure */
export function figureLimbs(g: FigureNode, view: string | undefined): Omit<LimbHit, 'template'>[] {
  const bones = g.assetRig?.bones ?? {}
  const kids = g.children ?? []
  const W = n(g.width) || 1
  const H = n(g.height) || 1
  const motions = kids.map((c) => (c.type === 'group' ? motionOf(c) : null))
  if (!motions.some(Boolean) || !bones['upper-arm-r']) return []
  const at = (b: string) => kids.findIndex((c) => c.name === b)
  const pt = (p: number[] | undefined): [number, number] | null =>
    p?.length === 2 ? [(p[0]! / 100) * W, (p[1]! / 100) * H] : null
  const run = Math.max(...motions.map((m) => (m ? m.delay + m.duration : 0)))
  const times = new Set<number>()
  for (let i = 0; i <= SAMPLES; i++) times.add(Math.round((run * i) / SAMPLES))
  // drawing the figure is the slow part: hands are looked at on the even samples only
  const even = new Set(times)
  for (const m of motions)
    if (m) for (const k of m.kf) times.add(Math.round(m.delay + k.offset * m.duration))
  const moments = [...times].sort((a, b) => a - b)
  const base = { group: String(g.id), asset: String(g.assetId) }
  const out: Omit<LimbHit, 'template'>[] = []
  const worst = new Map<string, { v: number; at: number; count: number }>()
  const note = (kind: LimbHit['kind'], bone: string, v: number, t: number) => {
    const key = `${kind}\t${bone}`
    const w = worst.get(key) ?? { v: 0, at: t, count: 0 }
    w.count++
    if (Math.abs(v) > Math.abs(w.v)) [w.v, w.at] = [v, t]
    worst.set(key, w)
  }
  // the hands' visible area at rest, alone and among the rest of the figure
  const hands = ['hand-l', 'hand-r'].filter((b) => at(b) >= 0)
  const k = 120 / Math.max(W, H)
  const [w, h] = [Math.ceil(W * k) + 40, Math.ceil(H * k) + 40]
  // each hand's area drawn alone (at rest: only a scale changes it, and that is its own hit)
  const alone = new Map<number, number>()
  const restLeaves = figureLeaves(g)
  for (const b of hands) {
    const i = at(b)
    const own = restLeaves.map((l, j) => ({ ...l, label: j })).filter((l) => l.top === i)
    alone.set(i, raster(own, w, h, k, -20 / k, -20 / k).filter((v) => v >= 0).length)
  }
  const visible = (pose?: (c: FigureNode, i: number) => Affine | undefined) => {
    const leaves = figureLeaves(g, pose)
    const px = raster(
      leaves.map((l, i) => ({ ...l, label: i })),
      w,
      h,
      k,
      -20 / k,
      -20 / k,
    )
    const seen = new Map<number, number>()
    for (const v of px) if (v >= 0) seen.set(leaves[v]!.top, (seen.get(leaves[v]!.top) ?? 0) + 1)
    return (b: string) => {
      const i = at(b)
      const a = alone.get(i) ?? 0
      return a ? (seen.get(i) ?? 0) / a : 1
    }
  }
  const rest = visible()
  // the near hand in a side view; both hands in any other
  const watched = hands
    .filter((b) => view !== 'side' || b === 'hand-r')
    .filter((b) => rest(b) >= 0.6)
  for (const t of moments) {
    const ms = kids.map((c, i) => moved(c, motions[i] ?? null, t) ?? ([1, 0, 0, 1, 0, 0] as Affine))
    const of = (b: string) => (at(b) >= 0 ? ms[at(b)]! : null)
    for (const [b, bone] of Object.entries(bones)) {
      const parent = bone.parent ? of(bone.parent) : null
      const mine = of(b)
      const j = pt(bone.pivot)
      if (!parent || !mine || !j) continue
      const [ax, ay] = apply(mine, ...j)
      const [bx, by] = apply(parent, ...j)
      const gap = Math.hypot(ax - bx, ay - by) / H
      if (gap > GAP) note('gap', b, gap, t)
      if (b.startsWith('x-') && bone.parent?.startsWith('hand')) {
        const tilt = wrap(turnOf(mine))
        if (Math.abs(tilt) > PROP_TILT) note('prop-tilt', b, tilt, t)
      }
      if (b.startsWith('hand') && scaleOf(mine) < SHRUNK) note('shrunk', b, scaleOf(mine), t)
    }
    if (view === 'side')
      for (const [upper, lower, sign] of [
        ['upper-arm', 'forearm', -1],
        ['thigh', 'shin', 1],
      ] as const)
        for (const s of ['l', 'r']) {
          const [u, l] = [`${upper}-${s}`, `${lower}-${s}`]
          const [mu, ml] = [of(u), of(l)]
          const [pu, eu, pl, el] = [
            pt(bones[u]?.pivot),
            pt(bones[u]?.end),
            pt(bones[l]?.pivot),
            pt(bones[l]?.end),
          ]
          if (!mu || !ml || !pu || !eu || !pl || !el) continue
          const d = (m: Affine, a: [number, number], b: [number, number]) => {
            const [x0, y0] = apply(m, ...a)
            const [x1, y1] = apply(m, ...b)
            return [x1 - x0, y1 - y0] as const
          }
          const [ux, uy] = d(mu, pu, eu)
          const [lx, ly] = d(ml, pl, el)
          // the bend from the upper bone to the lower: an elbow folds the hand forward
          // (towards +x, a negative turn), a knee the foot back (a positive one)
          const bend = (Math.atan2(ux * ly - uy * lx, ux * lx + uy * ly) * 180) / Math.PI
          const wrong = -sign * bend
          if (wrong > BACKWARDS) note('backwards', l, wrong, t)
        }
    if (watched.length && even.has(t)) {
      const seen = visible((c, i) => ms[i])
      for (const b of watched) if (seen(b) < 0.25) note('hidden', b, 1 - seen(b), t)
    }
  }
  for (const [key, v] of worst) {
    const [kind, bone] = key.split('\t') as [LimbHit['kind'], string]
    // a hand hidden for a moment as it swings is natural: a tenth of the run at least
    const of = kind === 'hidden' ? even.size : moments.length
    if (kind === 'hidden' && v.count / of < 0.1) continue
    out.push({ ...base, kind, bone, at: v.at, value: v.v, share: v.count / of })
  }
  // neighbouring keyframes that turn one bone too far
  for (const [i, c] of kids.entries()) {
    const m = motions[i]
    if (!m) continue
    for (let j = 1; j < m.kf.length; j++) {
      const [a, b] = [m.kf[j - 1]!, m.kf[j]!]
      if (typeof a.rotate !== 'number' || typeof b.rotate !== 'number') continue
      const d = Math.abs(b.rotate - a.rotate)
      if (d > JUMP)
        out.push({
          ...base,
          kind: 'jump',
          bone: String(c.name ?? c.id),
          at: Math.round(m.delay + b.offset * m.duration),
          value: d,
          share: 0,
        })
    }
  }
  return out
}

/** severity for ranking: each kind scaled so its threshold is 1 */
export const severity = (h: Pick<LimbHit, 'kind' | 'value' | 'share'>) =>
  ({
    backwards: Math.abs(h.value) / BACKWARDS,
    gap: h.value / GAP,
    'prop-tilt': Math.abs(h.value) / PROP_TILT,
    shrunk: SHRUNK / Math.max(0.01, h.value),
    hidden: h.share * 10,
    jump: h.value / JUMP,
  })[h.kind]

/** every hit of a template's animated humanoid figures */
export function limbHits(t: unknown, views: Map<string, string | undefined>): LimbHit[] {
  const template = String((t as { id?: unknown }).id ?? '')
  const out: LimbHit[] = []
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit)
    if (!v || typeof v !== 'object') return
    const o = v as FigureNode
    if (o.type === 'group' && typeof o.assetId === 'string' && o.assetRig?.bones) {
      for (const hit of figureLimbs(o, views.get(o.assetId))) out.push({ template, ...hit })
      return
    }
    for (const x of Object.values(o)) if (x && typeof x === 'object') visit(x)
  }
  visit(t)
  return out
}

/** each asset's view (`side`, `front`, …) from its metadata */
export function assetViews(assets: Map<string, string>): Map<string, string | undefined> {
  const out = new Map<string, string | undefined>()
  for (const [id, svg] of assets) out.set(id, /"view":"([a-z-]+)"/.exec(svg)?.[1])
  return out
}

/** held props that hang or hold something and so stay upright as the hand turns */
export const UPRIGHT = /^x-(tote|bag|sack|shopping-bag|cup|mug|glass|tray|bucket|lantern)(-|$)/

/**
 * every upright prop of a template's figures kept upright: its keyframes' turns set to 0, so
 * it hangs from (or sits in) the hand at its grip, which its moves still carry; the paths of
 * the motions changed
 */
export function uprightProps(t: unknown): (string | number)[][] {
  const out: (string | number)[][] = []
  const visit = (v: unknown, path: (string | number)[]) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, [...path, i]))
    if (!v || typeof v !== 'object') return
    const o = v as FigureNode
    const a = o.animation as { effect?: string; params?: { kf?: unknown } } | undefined
    if (o.type === 'group' && typeof o.name === 'string' && UPRIGHT.test(o.name) && a?.params?.kf) {
      const kf = parseKeyframes(a.params.kf)
      if (kf.some((k) => Math.abs(k.rotate ?? 0) > 0.5)) {
        const raw = typeof a.params.kf === 'string' ? JSON.parse(a.params.kf) : a.params.kf
        const fixed = (raw as Record<string, unknown>[]).map((k) =>
          typeof k.rotate === 'number' ? { ...k, rotate: 0 } : k,
        )
        a.params.kf = typeof a.params.kf === 'string' ? JSON.stringify(fixed) : fixed
        out.push([...path, 'animation', 'params', 'kf'])
      }
    }
    for (const [k, x] of Object.entries(o)) if (x && typeof x === 'object') visit(x, [...path, k])
  }
  visit(t, [])
  return out
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--report')
  const file = at >= 0 ? args[at + 1] : undefined
  const ids = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1))
  const views = assetViews(libraryAssets())
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
  const write = args.includes('--write')
  const all: LimbHit[] = []
  for (const f of files) {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    if (!text.includes('"assetRig"') || !text.includes('"keyframes"')) continue
    const t = JSON.parse(text)
    if (write && !FIGURE_PENDING.has(t.id)) {
      const fixed = uprightProps(t)
      if (fixed.length) {
        writeFileSync(
          join(TEMPLATES_DIR, f),
          fixed.reduce((s, p) => setAt(s, p, valueAt(t, p)), text),
        )
        console.log(`${f}: ${fixed.length} held prop(s) kept upright`)
      }
    }
    all.push(...limbHits(t, views))
  }
  all.sort((a, b) => severity(b) - severity(a))
  if (file) writeFileSync(file, `${JSON.stringify(all, null, 1)}\n`)
  const kinds = new Map<string, number>()
  for (const h of all) kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1)
  console.log(`${all.length} hit(s): ${[...kinds].map(([k, v]) => `${k} ${v}`).join(', ')}`)
}
