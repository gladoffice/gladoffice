// SPDX-License-Identifier: Apache-2.0
// The reader's clean-up of a canvas fly-through (docs/spec/fly-through.md, 10.1): string tests
// only, no DOM. Unknown fields are kept as written; known ones are checked, clamped or dropped.
import type { CanvasElement } from '../../types'
import type { CanvasBoard, CanvasDecoration, CanvasFlyThrough } from '../../types-fly-through'
import { isCatalogName } from '@gladoffice/platform/catalog-name'
import { parseColor } from '@gladoffice/ui/color'
import type { FlyThroughBaseFields } from '../layers/sanitize'

/** at most this many decorations */
export const MAX_DECORATIONS = 200

type Raw = Record<string, unknown>
const obj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * a CSS colour the editors read (`parseColor`: hex, rgb()/rgba(), hsl()/hsla() of numbers and
 * percentages, a CSS name) or `transparent`: nothing a stylesheet or markup could read as syntax
 */
export const safeColor = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= 64 &&
  v === v.trim() &&
  (v.toLowerCase() === 'transparent' || parseColor(v) !== null)

/** `o` with `key` set to `value`, or without it when `value` is undefined */
function put(o: Raw, key: string, value: unknown) {
  if (value === undefined) delete o[key]
  else o[key] = value
}

function cleanBoard(v: unknown): CanvasBoard | null {
  if (!obj(v) || !num(v.x) || !num(v.y)) return null
  const out: Raw = { ...v, x: clamp(v.x, -1e6, 1e6), y: clamp(v.y, -1e6, 1e6) }
  put(out, 'rotation', num(v.rotation) ? clamp(v.rotation, -180, 180) : undefined)
  put(out, 'scale', num(v.scale) ? clamp(v.scale, 0.05, 20) : undefined)
  put(out, 'fill', safeColor(v.fill) ? v.fill : undefined)
  put(out, 'shape', isCatalogName(v.shape) ? v.shape : undefined)
  return out as unknown as CanvasBoard
}

function cleanDecorations(v: unknown): CanvasDecoration[] | undefined {
  if (!Array.isArray(v)) return undefined
  const ids = new Set<string>()
  const out: CanvasDecoration[] = []
  for (const d of v) {
    // the shape of an element here; the reader also runs its own element check (elementProblem)
    if (!obj(d) || !obj(d.element)) continue
    const element = d.element as unknown as CanvasElement & Raw
    if (typeof element.id !== 'string' || !element.id || typeof element.type !== 'string') continue
    if (!['x', 'y', 'width', 'height'].every((k) => num(element[k]))) continue
    if (ids.has(element.id)) continue
    ids.add(element.id)
    const clean: Raw = { ...d }
    put(clean, 'lift', num(d.lift) ? clamp(d.lift, 0, 1000) : undefined)
    out.push(clean as unknown as CanvasDecoration)
    if (out.length >= MAX_DECORATIONS) break
  }
  return out.length ? out : undefined
}

/** a well-formed canvas fly-through; `ids`: the stops whose boards are kept */
export function sanitizeCanvas(
  raw: Raw,
  base: FlyThroughBaseFields,
  ids?: ReadonlySet<string>,
): CanvasFlyThrough {
  const out: Raw = { ...raw, kind: 'canvas' }
  for (const key of ['stops', 'seed', 'layers', 'assets'] as const) put(out, key, base[key])
  let boards: Record<string, CanvasBoard> | undefined
  if (obj(raw.boards)) {
    boards = {}
    for (const [id, b] of Object.entries(raw.boards)) {
      const clean = ids && !ids.has(id) ? null : cleanBoard(b)
      if (clean) boards[id] = clean
    }
    if (!Object.keys(boards).length) boards = undefined
  }
  put(out, 'boards', boards)
  put(out, 'decorations', cleanDecorations(raw.decorations))
  put(out, 'plane', safeColor(raw.plane) ? raw.plane : undefined)
  if (raw.card !== null) {
    const card = obj(raw.card) ? ({ ...raw.card } as Raw) : undefined
    if (card) {
      put(card, 'fill', safeColor(card.fill) ? card.fill : undefined)
      put(card, 'radius', num(card.radius) ? clamp(card.radius, 0, 2000) : undefined)
      put(card, 'shadow', typeof card.shadow === 'boolean' ? card.shadow : undefined)
    }
    put(out, 'card', card)
  }
  if (raw.depth !== null) {
    const depth = obj(raw.depth) ? ({ ...raw.depth } as Raw) : undefined
    if (depth) put(depth, 'tilt', num(depth.tilt) ? clamp(depth.tilt, 0, 20) : undefined)
    put(out, 'depth', depth)
  }
  put(out, 'tiltAtRest', typeof raw.tiltAtRest === 'boolean' ? raw.tiltAtRest : undefined)
  return out as unknown as CanvasFlyThrough
}
