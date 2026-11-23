// SPDX-License-Identifier: MIT
// Limbs in motion (docs/spec/svg-asset-library.md, 13, Limbs in motion): every animated
// humanoid library figure of a template is sampled over its run and each moment is measured in
// the figure's own units (a side view faces +x there, whatever mirrors it outside): a joint
// bent backwards (an elbow or knee past straight the wrong way), a joint pulled apart (the
// child's pivot away from where its parent carries it: a stretched limb, a hand off its held
// prop), a bone split (a bone the asset draws in several groups, such as a shin and its sock,
// whose groups move apart: the sock kicks while the bare shin stays), a held prop (an `x-` bone on a hand) turned far from its rest, a hand scaled down or
// hidden behind the body where the asset shows it, a hand past the sides or top of its layer's
// inset clip (an inset ends at the figure's box: a near-arm layer cut at a table top hid an arm
// reaching forward, and the far arm showed in its place), and neighbouring keyframes of one bone
// that turn it by more than JUMP degrees. A report, ranked; nothing is refused.
// `--write` keeps held props that hang or hold something (a tote, a cup) upright as the hand
// turns (`uprightProps`) and gives a split bone's still groups the motion of its moving one
// (`joinSplitBones`). `--rejoin` (with template ids) re-joins the pulled-apart limbs of those
// templates' figures: a child bone's moves recomputed so its pivot rides where its parent carries
// it, with keyframes in between where either turns far (`rejoinLimbs`); every other hit is for
// the owner to judge.
// usage: bun tools/arm-scan.ts [--report <file.json>] [--write] [--rejoin] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  keyframesAt,
  MAX_KEYFRAMES,
  parseKeyframes,
} from '@gladoffice/artboard/animation/effects/keyframes'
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
  kind: 'backwards' | 'gap' | 'split' | 'prop-tilt' | 'shrunk' | 'hidden' | 'clipped' | 'jump'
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
  // the layer's own inset clip, if any (a polygon or another shape is the author's own cut)
  const clip = ((g as { animations?: unknown }).animations as FigureNode[] | undefined)
    ?.map((a) => motionOf({ animation: a } as FigureNode))
    .find((m) => m?.kf.some((k) => (k as { inset?: unknown }).inset))
  // the near hand in a side view; both hands in any other
  const watched = hands
    .filter((b) => view !== 'side' || b === 'hand-r')
    .filter((b) => rest(b) >= 0.6)
  // the bones the asset draws in several groups
  const split = new Map<string, number[]>()
  for (const [i, c] of kids.entries())
    if (c.type === 'group' && typeof c.name === 'string')
      split.set(c.name, [...(split.get(c.name) ?? []), i])
  for (const [b, is] of split) if (is.length < 2) split.delete(b)
  for (const t of moments) {
    const ms = kids.map((c, i) => moved(c, motions[i] ?? null, t) ?? ([1, 0, 0, 1, 0, 0] as Affine))
    const of = (b: string) => (at(b) >= 0 ? ms[at(b)]! : null)
    for (const [b, is] of split) {
      // the bone's pivot and end (or the first group's box) carried by each of its groups
      const c0 = kids[is[0]!]!
      const ends = [pt(bones[b]?.pivot), pt(bones[b]?.end)].filter((p) => p !== null)
      const ps = ends.length
        ? ends
        : ([
            [n(c0.x), n(c0.y)],
            [n(c0.x) + n(c0.width), n(c0.y) + n(c0.height)],
          ] as [number, number][])
      let d = 0
      for (const p of ps) {
        const [ax, ay] = apply(ms[is[0]!]!, ...p)
        for (const i of is.slice(1)) {
          const [bx, by] = apply(ms[i]!, ...p)
          d = Math.max(d, Math.hypot(ax - bx, ay - by) / H)
        }
      }
      if (d > GAP) note('split', b, d, t)
    }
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
    if (clip) {
      const p = Math.min(1, Math.max(0, (t - clip.delay) / clip.duration))
      const [top, right, , left] = ((keyframesAt(clip.kf, p) as { inset?: number[] }).inset ?? [
        0, 0, 0, 0,
      ]) as number[]
      for (const b of hands) {
        const tip = pt(bones[b]?.end)
        const m = of(b)
        if (!tip || !m) continue
        const [x, y] = apply(m, ...tip)
        // the bottom is the deliberate cut (a table top, a frame); the sides and top are the box's
        const past = Math.max(
          (n(left) / 100) * W - x,
          x - (1 - n(right) / 100) * W,
          (n(top) / 100) * H - y,
        )
        if (past > GAP * H) note('clipped', b, past / H, t)
      }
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

/** a re-joined child's pieces: the most a bone may turn in one (degrees) and the least pieces
 * a segment is cut into, tried in turn */
const LEVELS: [number, number][] = [
  [30, 1],
  [15, 4],
  [10, 6],
  [7.5, 8],
  // a parent already keyed densely: its keyframes alone
  [360, 1],
]
const r1 = (v: number) => Math.round(v * 10) / 10

/**
 * every pulled-apart limb of a figure joined again: each child bone (parents first) whose pivot
 * leaves the point its parent carries by more than GAP gets new moves, its turns and scale as
 * they were and its x and y set so that its pivot sits where the parent carries it, at its own
 * keyframes and its parent's and at in-betweens wherever either turns by more than LEVELS allow (those
 * pieces play linear); the bones changed
 */
export function rejoinLimbs(g: FigureNode): string[] {
  const bones = g.assetRig?.bones ?? {}
  const kids = g.children ?? []
  const W = n(g.width) || 1
  const H = n(g.height) || 1
  const depth = (b: string, seen = 0): number => {
    const p = bones[b]?.parent
    return p && bones[p] && seen < 20 ? 1 + depth(p, seen + 1) : 0
  }
  const names = Object.keys(bones)
    .filter((b) => bones[b]!.parent && bones[b]!.pivot?.length === 2)
    .sort((a, b) => depth(a) - depth(b))
  const changed: string[] = []
  for (const b of names) {
    const p = kids.find((c) => c.name === bones[b]!.parent)
    if (!p) continue
    const [jx, jy] = [(bones[b]!.pivot![0]! / 100) * W, (bones[b]!.pivot![1]! / 100) * H]
    let any = false
    for (const c of kids.filter((k) => k.name === b)) {
      const cm = motionOf(c)
      if (!cm) continue
      const pm = motionOf(p)
      const at = (o: number) => cm.delay + o * cm.duration
      const gapAt = (o: number) => {
        const [ax, ay] = apply(moved(c, motionOf(c), at(o)) ?? [1, 0, 0, 1, 0, 0], jx, jy)
        const [bx, by] = apply(moved(p, pm, at(o)) ?? [1, 0, 0, 1, 0, 0], jx, jy)
        return Math.hypot(ax - bx, ay - by) / H
      }
      let worst = 0
      for (let i = 0; i <= SAMPLES; i++) worst = Math.max(worst, gapAt(i / SAMPLES))
      if (worst <= GAP) continue
      // the offsets: the child's keyframes, the parent's on the child's run, and in-betweens
      const own = new Map(cm.kf.map((k) => [k.offset, k]))
      const marks = new Set(cm.kf.map((k) => k.offset))
      if (pm)
        for (const k of pm.kf) {
          const o = (pm.delay + k.offset * pm.duration - cm.delay) / cm.duration
          if (o > 0 && o < 1) marks.add(Math.round(o * 1e5) / 1e5)
        }
      const base = [...marks].sort((x, y) => x - y)
      const turn = (m: Motion | null, o: number) =>
        m ? n((keyframesAt(m.kf, (at(o) - m.delay) / m.duration) as { rotate?: number }).rotate) : 0
      const plan = (step: number, least: number) => {
        const out: { o: number; split: boolean }[] = []
        for (const [i, o] of base.entries()) {
          const next = base[i + 1]
          if (next === undefined) {
            out.push({ o, split: false })
            break
          }
          const d = Math.max(
            Math.abs(turn(pm, next) - turn(pm, o)),
            Math.abs(turn(cm, next) - turn(cm, o)),
          )
          const pieces = Math.max(least, Math.ceil(d / step))
          for (let s = 0; s < pieces; s++)
            out.push({
              o: Math.round((o + ((next - o) * s) / pieces) * 1e5) / 1e5,
              split: pieces > 1,
            })
        }
        return out
      }
      const a = c.animation as { params: { kf: unknown } }
      const was = a.params.kf
      const keyed = (marks2: { o: number; split: boolean }[]) =>
        marks2.map(({ o, split }) => {
          const f = keyframesAt(cm.kf, o) as Record<string, unknown>
          const rot = n(f.rotate)
          const k = n(f.scale, 1)
          const ox = n(c.x) + (cm.origin[0] / 100) * n(c.width)
          const oy = n(c.y) + (cm.origin[1] / 100) * n(c.height)
          const [px, py] = apply(moved(p, pm, at(o)) ?? [1, 0, 0, 1, 0, 0], jx, jy)
          const r = (rot * Math.PI) / 180
          const [cs, sn] = [Math.cos(r) * k, Math.sin(r) * k]
          // the move that puts the turned pivot on the parent's point
          const x = px - ox - (cs * (jx - ox) - sn * (jy - oy))
          const y = py - oy - (sn * (jx - ox) + cs * (jy - oy))
          const src = own.get(o)
          const out: Record<string, unknown> = { ...(src ?? {}), offset: o }
          // turns and scale as written at its own keyframes, as sampled at new ones
          for (const key of Object.keys(f))
            if (key !== 'x' && key !== 'y' && typeof f[key] === 'number' && !(src && key in src))
              out[key] = f[key]
          out.x = r1(x)
          out.y = r1(y)
          delete out.ease
          if (!split && src?.ease) out.ease = src.ease
          return out
        })
      // finer pieces until the joint holds between them too: a linear piece only follows an
      // eased parent closely when it is short
      let best: { kf: Record<string, unknown>[]; gap: number } | null = null
      for (const [step, least] of LEVELS) {
        const marks2 = plan(step, least)
        if (marks2.length > MAX_KEYFRAMES) continue
        const kf = keyed(marks2)
        a.params.kf = typeof was === 'string' ? JSON.stringify(kf) : kf
        let gap = 0
        for (let i = 0; i <= SAMPLES * 4; i++) gap = Math.max(gap, gapAt(i / (SAMPLES * 4)))
        if (!best || gap < best.gap) best = { kf, gap }
        if (gap <= GAP / 2) break
      }
      if (!best) {
        a.params.kf = was
        continue
      }
      a.params.kf = typeof was === 'string' ? JSON.stringify(best.kf) : best.kf
      any = true
    }
    if (any) changed.push(b)
  }
  return changed
}

/** severity for ranking: each kind scaled so its threshold is 1 */
export const severity = (h: Pick<LimbHit, 'kind' | 'value' | 'share'>) =>
  ({
    backwards: Math.abs(h.value) / BACKWARDS,
    gap: h.value / GAP,
    split: h.value / GAP,
    'prop-tilt': Math.abs(h.value) / PROP_TILT,
    shrunk: SHRUNK / Math.max(0.01, h.value),
    hidden: h.share * 10,
    clipped: h.value / GAP,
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

/**
 * every split bone of a template's figures joined: where some of a bone's groups move with one
 * motion and the rest stand still, the still ones are given that motion, turning about the same
 * point (its origin set in their own box when their pivot is elsewhere); the paths of the
 * animations added
 */
export function joinSplitBones(t: unknown): (string | number)[][] {
  const out: (string | number)[][] = []
  const visit = (v: unknown, path: (string | number)[]) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, [...path, i]))
    if (!v || typeof v !== 'object') return
    const o = v as FigureNode
    if (o.type === 'group' && typeof o.assetId === 'string' && o.assetRig?.bones?.['upper-arm-r']) {
      const kids = o.children ?? []
      const byName = new Map<string, number[]>()
      for (const [i, c] of kids.entries())
        if (c.type === 'group' && typeof c.name === 'string')
          byName.set(c.name, [...(byName.get(c.name) ?? []), i])
      for (const is of byName.values()) {
        if (is.length < 2) continue
        const moving = is.filter((i) => motionOf(kids[i]!))
        const still = is.filter((i) => !kids[i]!.animation)
        if (!moving.length || !still.length) continue
        const a = kids[moving[0]!]!.animation as Record<string, unknown>
        const same = moving.every((i) => JSON.stringify(kids[i]!.animation) === JSON.stringify(a))
        if (!same) continue
        const src = kids[moving[0]!]!
        const m = motionOf(src)!
        // only a motion that carries the bone's pivot or end off its place splits it (a sway of
        // a degree or two in a pompom does not)
        const W = n(o.width) || 1
        const H = n(o.height) || 1
        const bone = o.assetRig.bones[String(src.name)]
        const ends = [bone?.pivot, bone?.end]
          .filter((p): p is [number, number] => p?.length === 2)
          .map((p) => [(p[0] / 100) * W, (p[1] / 100) * H] as [number, number])
        let far = 0
        for (let k = 0; k <= SAMPLES; k++) {
          const mv = moved(src, m, m.delay + (m.duration * k) / SAMPLES)!
          for (const [x, y] of ends) {
            const [ax, ay] = apply(mv, x, y)
            far = Math.max(far, Math.hypot(ax - x, ay - y) / H)
          }
        }
        if (far <= GAP) continue
        // the turning point in the figure's units
        const ox = n(src.x) + (m.origin[0] / 100) * n(src.width)
        const oy = n(src.y) + (m.origin[1] / 100) * n(src.height)
        for (const i of still) {
          const c = kids[i]!
          const anim = structuredClone(a) as { params: Record<string, unknown> }
          const own = Array.isArray(c.pivot) ? (c.pivot as number[]) : [50, 50]
          const px = ((ox - n(c.x)) / (n(c.width) || 1)) * 100
          const py = ((oy - n(c.y)) / (n(c.height) || 1)) * 100
          const r = (v: number) => Math.round(v * 10) / 10
          // the renderer turns a group with no origin about its pivot
          const ex = n(c.x) + (own[0]! / 100) * n(c.width)
          const ey = n(c.y) + (own[1]! / 100) * n(c.height)
          if (Math.hypot(ex - ox, ey - oy) > 0.5) anim.params.origin = `${r(px)} ${r(py)}`
          else delete anim.params.origin
          c.animation = anim
          out.push([...path, 'children', i, 'animation'])
        }
      }
      return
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
  const rejoin = args.includes('--rejoin') && ids.length > 0
  const all: LimbHit[] = []
  for (const f of files) {
    const text = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
    if (!text.includes('"assetRig"') || !text.includes('"keyframes"')) continue
    const t = JSON.parse(text)
    if (write && !FIGURE_PENDING.has(t.id)) {
      const fixed = uprightProps(t)
      const joined = joinSplitBones(t)
      if (fixed.length || joined.length) {
        writeFileSync(
          join(TEMPLATES_DIR, f),
          [...fixed, ...joined].reduce((s, p) => setAt(s, p, valueAt(t, p)), text),
        )
        if (fixed.length) console.log(`${f}: ${fixed.length} held prop(s) kept upright`)
        if (joined.length) console.log(`${f}: ${joined.length} split bone group(s) joined`)
      }
    }
    if (rejoin) {
      const paths: (string | number)[][] = []
      const visit = (v: unknown, path: (string | number)[]) => {
        if (Array.isArray(v)) return v.forEach((x, i) => visit(x, [...path, i]))
        if (!v || typeof v !== 'object') return
        const o = v as FigureNode
        if (
          o.type === 'group' &&
          typeof o.assetId === 'string' &&
          o.assetRig?.bones?.['upper-arm-r']
        ) {
          const before = (o.children ?? []).map((c) => JSON.stringify(c.animation ?? null))
          const fixed = rejoinLimbs(o)
          if (fixed.length) console.log(`${f}: ${String(o.id)} re-joined ${fixed.join(' ')}`)
          for (const [i, c] of (o.children ?? []).entries())
            if (JSON.stringify(c.animation ?? null) !== before[i])
              paths.push([...path, 'children', i, 'animation', 'params', 'kf'])
          return
        }
        for (const [k, x] of Object.entries(o))
          if (x && typeof x === 'object') visit(x, [...path, k])
      }
      visit(t, [])
      if (paths.length) {
        const now = readFileSync(join(TEMPLATES_DIR, f), 'utf8')
        writeFileSync(
          join(TEMPLATES_DIR, f),
          paths.reduce((s, p) => setAt(s, p, valueAt(t, p)), now),
        )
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
