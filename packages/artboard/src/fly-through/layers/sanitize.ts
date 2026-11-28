// SPDX-License-Identifier: Apache-2.0
// The reader's clean-up of a fly-through's background layers (docs/spec/fly-through.md, 12.1):
// string tests only, no DOM. Unknown fields and names are kept as written.
import type { FlyThroughBackLayer, FlyThroughStop } from '../../types-fly-through'
import { isCatalogName } from '@gladoffice/platform/catalog-name'
import { safeColor } from '../canvas/sanitize'

/** at most this many layers */
export const MAX_LAYERS = 12

/** the fields every kind's fly-through shares, cleaned once by `sanitizeFlyThrough` */
export interface FlyThroughBaseFields {
  stops?: Record<string, FlyThroughStop>
  seed?: number
  layers?: FlyThroughBackLayer[]
  assets?: Record<string, string>
}

type Raw = Record<string, unknown>
const obj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]*$/

function put(o: Raw, key: string, value: unknown) {
  if (value === undefined) delete o[key]
  else o[key] = value
}

const ranged = (v: unknown, lo: number, hi: number) => (num(v) ? clamp(v, lo, hi) : undefined)

function cleanPieces(v: unknown, assets: Readonly<Record<string, string>>): Raw | undefined {
  if (!obj(v) || !Array.isArray(v.assets) || !num(v.every)) return undefined
  const ids = v.assets.filter((id): id is string => typeof id === 'string' && id in assets)
  const lift = Array.isArray(v.lift) && v.lift.length === 2 && v.lift.every(num) ? v.lift : [0, 0]
  if (!ids.length) return undefined
  const out: Raw = {
    ...v,
    assets: ids,
    every: clamp(v.every, 20, 100_000),
    lift: [clamp(lift[0] as number, -2, 2), clamp(lift[1] as number, -2, 2)],
  }
  put(out, 'height', ranged(v.height, 0.005, 4))
  return out
}

/** a layer as the reader keeps it, or null when it is not an object */
function cleanLayer(
  v: unknown,
  assets: Readonly<Record<string, string>>,
): FlyThroughBackLayer | null {
  if (!obj(v)) return null
  const out: Raw = { ...v }
  const had = ['src', 'asset', 'colors', 'pieces'].some((k) => k in v)
  put(out, 'src', typeof v.src === 'string' && PICTURE.test(v.src) ? v.src : undefined)
  put(out, 'asset', typeof v.asset === 'string' && v.asset in assets ? v.asset : undefined)
  const colors = Array.isArray(v.colors) ? v.colors.filter(safeColor).slice(0, 4) : []
  put(out, 'colors', colors.length ? colors : undefined)
  put(out, 'pieces', cleanPieces(v.pieces, assets))
  // a layer whose content was there but cannot be drawn is gone; one with none is kept as written
  if (had && !['src', 'asset', 'colors', 'pieces'].some((k) => k in out)) return null
  put(out, 'depth', ranged(v.depth, 0, 2))
  for (const key of ['repeat', 'align'] as const)
    put(out, key, isCatalogName(v[key]) ? v[key] : undefined)
  put(out, 'height', ranged(v.height, 0.02, 4))
  put(out, 'lift', ranged(v.lift, -1, 1))
  put(out, 'mirror', typeof v.mirror === 'boolean' ? v.mirror : undefined)
  put(out, 'opacity', ranged(v.opacity, 0, 1))
  put(out, 'drift', ranged(v.drift, -1, 1))
  put(out, 'name', typeof v.name === 'string' && v.name ? v.name.slice(0, 256) : undefined)
  return out as FlyThroughBackLayer
}

/** the layers a fly-through keeps, at most 12; undefined when none */
export function cleanLayers(
  v: unknown,
  assets: Readonly<Record<string, string>> = {},
): FlyThroughBackLayer[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = v
    .map((layer) => cleanLayer(layer, assets))
    .filter((l): l is FlyThroughBackLayer => l !== null)
    .slice(0, MAX_LAYERS)
  return out.length ? out : undefined
}
