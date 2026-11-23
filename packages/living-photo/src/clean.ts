// SPDX-License-Identifier: Apache-2.0
// cleanLiving: the one gate every Living Photo passes through (.glad reading, templates,
// AI ops; docs/spec/living-photo.md, 2). Pure: no DOM.
import {
  DEFAULT_LAYERS,
  type LayerKind,
  type LivingLayer,
  type LivingPhoto,
  MASK_MAX_BYTES,
  RANGES,
  type WaterMode,
} from './types'

const MODES: readonly WaterMode[] = ['waves', 'ripples', 'flow']
const PNG = 'data:image/png;base64,'

type Range = keyof typeof RANGES

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** `x` clamped to its range, or `fallback` when it is not a finite number */
function num(x: unknown, range: Range, fallback: number): number {
  const [lo, hi] = RANGES[range]
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback
}

const unit = (x: unknown): number | undefined =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : undefined

function cleanLayer(x: Record<string, unknown>): LivingLayer | undefined {
  const kind = x.kind as LayerKind
  if (typeof kind !== 'string' || !Object.hasOwn(DEFAULT_LAYERS, kind)) return undefined
  const d = DEFAULT_LAYERS[kind] as Record<string, unknown>
  const out: Record<string, unknown> = { kind }
  for (const key of Object.keys(d)) {
    if (key === 'kind') continue
    if (key === 'mode') out.mode = MODES.includes(x.mode as WaterMode) ? x.mode : d.mode
    else out[key] = num(x[key], key as Range, d[key] as number)
  }
  if (kind === 'sparkle') out.count = Math.round(out.count as number)
  return out as LivingLayer
}

/** a valid LivingPhoto from anything, or undefined when nothing living is left */
export function cleanLiving(x: unknown): LivingPhoto | undefined {
  if (!isObject(x) || x.v !== 1 || !Array.isArray(x.layers)) return undefined
  const seen = new Set<LayerKind>()
  const layers: LivingLayer[] = []
  for (const raw of x.layers) {
    const layer = isObject(raw) ? cleanLayer(raw) : undefined
    if (!layer || seen.has(layer.kind)) continue
    seen.add(layer.kind)
    layers.push(layer)
  }
  if (!layers.length) return undefined
  const seed =
    typeof x.seed === 'number' && Number.isFinite(x.seed) ? Math.max(0, Math.floor(x.seed)) : 0
  const out: LivingPhoto = { v: 1, seed, layers }
  if (typeof x.masks === 'string' && x.masks.startsWith(PNG) && x.masks.length <= MASK_MAX_BYTES)
    out.masks = x.masks
  const horizon = unit(x.horizon)
  if (horizon !== undefined) out.horizon = horizon
  if (x.sun === null) out.sun = null
  else if (Array.isArray(x.sun) && x.sun.length === 2) {
    const sx = unit(x.sun[0])
    const sy = unit(x.sun[1])
    if (sx !== undefined && sy !== undefined) out.sun = [sx, sy]
  }
  return out
}
