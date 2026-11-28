// SPDX-License-Identifier: Apache-2.0
// The reader's clean-up of a fixed camera fly-through (docs/spec/fly-through.md, 13.1): string tests
// only, no DOM. Unknown fields are kept as written; known ones are checked, clamped or dropped.
import type { FixedObject, FixedFlyThrough, FixedState } from '../../types-fly-through'
import type { FlyThroughBaseFields } from '../layers/sanitize'
import { MAX_DECORATIONS, safeColor } from '../canvas/sanitize'

/** at most this many scene objects (a canvas's decorations' limit) */
export const MAX_FIXED_OBJECTS = MAX_DECORATIONS

type Raw = Record<string, unknown>
const obj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** each known number's range */
const RANGES: Record<string, [number, number]> = {
  x: [-1e6, 1e6],
  y: [-1e6, 1e6],
  width: [0, 1e6],
  height: [0, 1e6],
  rotation: [-3600, 3600],
  opacity: [0, 1],
}

function cleanState(v: unknown): FixedState | null {
  if (!obj(v)) return null
  const out: Raw = { ...v }
  for (const [key, [lo, hi]] of Object.entries(RANGES)) {
    if (num(v[key])) out[key] = clamp(v[key], lo, hi)
    else delete out[key]
  }
  for (const key of ['fill', 'color']) if (!safeColor(v[key])) delete out[key]
  return out as FixedState
}

function cleanObject(v: unknown, ids: ReadonlySet<string> | undefined): FixedObject | null {
  // the shape of an element here; the reader also runs its own element check (elementProblem)
  if (!obj(v) || !obj(v.element)) return null
  const el = v.element
  if (typeof el.id !== 'string' || !el.id || typeof el.type !== 'string') return null
  if (!['x', 'y', 'width', 'height'].every((k) => num(el[k]))) return null
  const out: Raw = { ...v }
  delete out.states
  if (obj(v.states)) {
    const states: Record<string, FixedState> = {}
    for (const [id, s] of Object.entries(v.states)) {
      const clean = ids && !ids.has(id) ? null : cleanState(s)
      if (clean) states[id] = clean
    }
    if (Object.keys(states).length) out.states = states
  }
  return out as unknown as FixedObject
}

/** a well-formed fixed camera fly-through; `ids`: the stops whose states are kept */
export function sanitizeFixed(
  raw: Raw,
  base: FlyThroughBaseFields,
  ids?: ReadonlySet<string>,
): FixedFlyThrough {
  const out: Raw = { ...raw, kind: 'fixed' }
  // the fields every kind shares, as the reader cleaned them (absent: dropped)
  for (const key of ['stops', 'seed', 'layers', 'assets'] as const)
    if (base[key] === undefined) delete out[key]
    else out[key] = base[key]
  if (!safeColor(raw.backdrop)) delete out.backdrop
  delete out.objects
  if (Array.isArray(raw.objects)) {
    const seen = new Set<string>()
    const objects: FixedObject[] = []
    for (const v of raw.objects) {
      const clean = cleanObject(v, ids)
      if (!clean || seen.has(clean.element.id)) continue
      seen.add(clean.element.id)
      objects.push(clean)
      if (objects.length >= MAX_FIXED_OBJECTS) break
    }
    if (objects.length) out.objects = objects
  }
  return out as unknown as FixedFlyThrough
}
