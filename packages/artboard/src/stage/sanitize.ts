// SPDX-License-Identifier: Apache-2.0
// The reader's clean-up of a continuous stage (docs/spec/slides-stage.md, 1, The file).
// String tests only, no DOM: it runs in every reader, the CLI's included.
import type { ArtboardDocument, Page } from '../types'
import type { ModelPose, Stage, StageStop, StripHero, StripItem, StripRole } from '../types-stage'
import { isEasingId } from '../animation/easing'
import { isCatalogName } from '@gladoffice/platform/catalog-name'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { glbLoadsOutside } from '../model3d/glad'
import { sanitizeField } from '../lightfield/params'
import type { StageStopRef } from './track'
import { MAX_STRIP_ITEMS } from './edit'
import { sanitizeCanvas } from './canvas/sanitize'

/** at most this much SVG in a strip's `assets` (chars) */
const MAX_ASSET_CHARS = 2 * 1024 * 1024

const ROLES = new Set<StripRole>(['coin', 'block', 'hazard', 'step', 'gap', 'prop'])
const LAYERS = new Set(['far', 'mid', 'near', 'front'])
const MOTIONS = new Set(['straight', 'spin', 'bounce', 'burst'])
const POSTER = /^data:image\/(png|jpeg|webp);base64,/

type Raw = Record<string, unknown>
const obj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** a number clamped into its range, or undefined */
const ranged = (v: unknown, lo: number, hi: number) => (num(v) ? clamp(v, lo, hi) : undefined)
/** the defined fields of `o` only */
const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/**
 * Whether an SVG asset is safe to keep: SVG markup with no script, no event handler, no
 * foreign content, no `@import` and no reference outside itself (only `#id` and picture
 * data URLs). The stage draws assets as pictures, where none of these run; the gate keeps
 * the file clean for every other reader.
 */
export function safeStageSvg(svg: string): boolean {
  if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) return false
  if (/<\s*(?:[\w-]+:)?(script|foreignObject|iframe|object|embed)\b/i.test(svg)) return false
  if (/\son[a-z]+\s*=/i.test(svg) || /javascript:|@import/i.test(svg)) return false
  for (const m of svg.matchAll(/(?:href\s*=\s*["']|url\(\s*["']?)([^"')]*)/gi)) {
    const ref = m[1]!.trim()
    if (!ref.startsWith('#') && !/^data:image\/(png|jpeg|webp|gif);/i.test(ref)) return false
  }
  return true
}

function cleanPose(v: unknown): ModelPose | undefined {
  if (!obj(v)) return undefined
  const keys = ['x', 'y', 'size', 'rx', 'ry', 'rz'] as const
  if (!keys.every((k) => num(v[k]))) return undefined
  const n = v as unknown as ModelPose
  return {
    x: clamp(n.x, -50000, 50000),
    y: clamp(n.y, -50000, 50000),
    size: clamp(n.size, 1, 50000),
    rx: clamp(n.rx, -3600, 3600),
    ry: clamp(n.ry, -3600, 3600),
    rz: clamp(n.rz, -3600, 3600),
  }
}

function cleanStop(v: unknown): StageStop {
  if (!obj(v)) return {}
  const poster = typeof v.poster === 'string' && POSTER.test(v.poster) ? v.poster : undefined
  return defined({
    gap: ranged(v.gap, 0, 1_000_000),
    duration: ranged(v.duration, 300, 6000),
    // an easing this version does not know is kept and runs linear
    ease:
      typeof v.ease === 'string' && (isEasingId(v.ease) || isCatalogName(v.ease))
        ? v.ease
        : undefined,
    motion: MOTIONS.has(v.motion as string) ? (v.motion as StageStop['motion']) : undefined,
    pose: cleanPose(v.pose),
    poster,
    posterOf: poster && typeof v.posterOf === 'string' ? v.posterOf : undefined,
    bend: ranged(v.bend, -1, 1),
  })
}

function cleanStops(v: unknown, ids?: ReadonlySet<string>): Record<string, StageStop> | undefined {
  if (!obj(v)) return undefined
  const out = Object.fromEntries(
    Object.entries(v)
      .filter(([id]) => !ids || ids.has(id))
      .map(([id, stop]) => [id, cleanStop(stop)]),
  )
  return Object.keys(out).length ? out : undefined
}

function cleanAssets(v: unknown): Record<string, string> | undefined {
  if (!obj(v)) return undefined
  let total = 0
  const out: Record<string, string> = {}
  for (const [id, svg] of Object.entries(v)) {
    if (typeof svg !== 'string' || !safeStageSvg(svg)) continue
    if ((total += svg.length) > MAX_ASSET_CHARS) break
    out[id] = svg
  }
  return Object.keys(out).length ? out : undefined
}

function cleanHero(v: unknown, assets: Record<string, string>): StripHero | null | undefined {
  if (v === null) return null
  if (!obj(v) || !str(v.asset) || !(v.asset in assets)) return undefined
  let frames: StripHero['frames']
  if (obj(v.frames)) {
    frames = {}
    for (const [name, bones] of Object.entries(v.frames)) {
      if (!obj(bones)) continue
      const kept = Object.entries(bones).filter(
        ([, m]) => Array.isArray(m) && m.length === 6 && m.every(num),
      )
      if (kept.length) frames[name] = Object.fromEntries(kept) as Record<string, number[]>
    }
    if (!Object.keys(frames).length) frames = undefined
  }
  return defined({ asset: v.asset, height: ranged(v.height, 1, 5000), frames })
}

function cleanItem(v: unknown, assets: Record<string, string>, ids?: ReadonlySet<string>) {
  if (!obj(v) || !str(v.id) || !str(v.stop) || !num(v.dx) || !ROLES.has(v.role as StripRole))
    return null
  if (ids && !ids.has(v.stop)) return null
  const size = (s: unknown) => (num(s) && s > 0 ? Math.min(s, 50000) : undefined)
  return defined({
    id: v.id,
    stop: v.stop,
    dx: clamp(v.dx, -1_000_000, 1_000_000),
    role: v.role as StripRole,
    asset: str(v.asset) && v.asset in assets ? v.asset : undefined,
    w: size(v.w),
    h: size(v.h),
    y: ranged(v.y, -50000, 50000),
    layer: v.role === 'prop' && LAYERS.has(v.layer as string) ? v.layer : undefined,
  }) as StripItem
}

/**
 * The stops whose entries a file keeps: every slide of a deck (a hidden slide keeps its
 * entry for when it shows again), every section of a website page
 */
export function stageStopIds(holder: ArtboardDocument | Page): StageStopRef[] {
  if ('pages' in holder) return holder.pages.map((p) => ({ id: p.id }))
  return holder.elements.filter((el) => el.role === 'section').map((el) => ({ id: el.id }))
}

/** the kinds this version draws; a new kind is a type error here until it is handled */
const KINDS: Record<Stage['kind'], true> = { strip: true, model: true, road: true, canvas: true }

/**
 * A stage of a kind this version does not know, whose kind is a name (docs/spec/slides-stage.md,
 * 1): the reader keeps it verbatim as `unknownStage` and nothing draws it.
 */
export const isUnknownStage = (raw: unknown): raw is Raw =>
  obj(raw) && isCatalogName(raw.kind) && !Object.hasOwn(KINDS, raw.kind)

/**
 * A well-formed stage, or null: an unknown kind, a strip or road without a theme, or a model
 * whose GLB is missing or names a file outside it drops the stage. With `stops`, the entries
 * and strip items of any other stop are dropped too.
 */
export function sanitizeStage(raw: unknown, stops?: readonly StageStopRef[]): Stage | null {
  if (!obj(raw)) return null
  const ids = stops ? new Set(stops.map((s) => s.id)) : undefined
  const base = {
    stops: cleanStops(raw.stops, ids),
    seed: num(raw.seed) ? Math.round(Math.abs(raw.seed)) % 2 ** 32 : undefined,
  }
  switch (raw.kind) {
    case 'strip': {
      if (!str(raw.theme)) return null
      const assets = cleanAssets(raw.assets) ?? {}
      const all = Array.isArray(raw.items) ? raw.items : []
      const items = all
        .map((i) => cleanItem(i, assets, ids))
        .filter((i): i is StripItem => i !== null)
        .slice(0, MAX_STRIP_ITEMS)
      // a role this version does not know: kept verbatim, not drawn
      const unknownItems = all
        .filter(
          (i): i is Raw =>
            obj(i) &&
            str(i.id) &&
            str(i.stop) &&
            (!ids || ids.has(i.stop)) &&
            isCatalogName(i.role) &&
            !ROLES.has(i.role as StripRole),
        )
        .map((i) => structuredClone(i))
      return defined({
        kind: 'strip' as const,
        theme: raw.theme,
        ...base,
        ground: ranged(raw.ground, 0.5, 0.95),
        scale: num(raw.scale) ? clamp(Math.round(raw.scale), 2, 8) : undefined,
        hero: cleanHero(raw.hero, assets),
        items: items.length ? items : undefined,
        unknownItems: unknownItems.length ? unknownItems : undefined,
        assets: Object.keys(assets).length ? assets : undefined,
      })
    }
    case 'model': {
      if (typeof raw.src !== 'string' || !GLB_DATA_URL.test(raw.src) || glbLoadsOutside(raw.src))
        return null
      const b = obj(raw.bounds) ? raw.bounds : {}
      const center = b.center
      const okCenter = Array.isArray(center) && center.length === 3 && center.every(num)
      const bounds =
        okCenter && num(b.radius) && b.radius > 0
          ? { center: [...center] as [number, number, number], radius: b.radius }
          : { center: [0, 0, 0] as [number, number, number], radius: 1 }
      return defined({
        kind: 'model' as const,
        src: raw.src,
        bounds,
        ...base,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 256) : undefined,
      })
    }
    case 'road': {
      if (!str(raw.theme)) return null
      return defined({
        kind: 'road' as const,
        theme: raw.theme,
        ...base,
        field: raw.field === undefined ? undefined : (sanitizeField(raw.field) ?? undefined),
        width: num(raw.width) && raw.width > 0 ? Math.min(raw.width, 1_000_000) : undefined,
      })
    }
    case 'canvas':
      return sanitizeCanvas(raw, base, ids)
    default:
      return null
  }
}

/**
 * A copy of `stage` with its stops (and strip items) under new ids: a template's stage on
 * the document made from it (`docFromTemplate`); an entry whose stop has no new id is dropped
 */
export function rekeyStage(stage: Stage, ids: ReadonlyMap<string, string>): Stage {
  const copy = structuredClone(stage)
  if (copy.stops)
    copy.stops = Object.fromEntries(
      Object.entries(copy.stops).flatMap(([id, stop]) => {
        const to = ids.get(id)
        return to === undefined ? [] : [[to, stop]]
      }),
    )
  if (copy.kind === 'canvas' && copy.boards)
    copy.boards = Object.fromEntries(
      Object.entries(copy.boards).flatMap(([id, b]) => (ids.has(id) ? [[ids.get(id)!, b]] : [])),
    )
  if (copy.kind === 'strip' && copy.items)
    copy.items = copy.items.flatMap((item) => {
      const to = ids.get(item.stop)
      return to === undefined ? [] : [{ ...item, stop: to }]
    })
  if (copy.kind === 'strip' && copy.unknownItems)
    copy.unknownItems = copy.unknownItems.flatMap((item) => {
      const to = ids.get(item.stop as string)
      return to === undefined ? [] : [{ ...item, stop: to }]
    })
  return copy
}
