// SPDX-License-Identifier: Apache-2.0
// A map in a `.glad` file (docs/spec/map-element.md, 3): the reader keeps a well-formed
// spec, drops malformed entries and fields, and drops the whole spec without a region (the
// group stays, its parts as they are).
import type { GroupElement, MapSpec } from '../types'
import { MAP_COLOR_KEYS, MAP_PROJECTIONS } from '../types-map'
import { isPlainColor } from '../text/runs'

const num = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const name = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 120
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

function region(v: unknown): MapSpec['region'] | undefined {
  if (v === 'world') return v
  if (record(v) && typeof v.country === 'string' && /^[A-Z0-9]{3}$/.test(v.country))
    return { country: v.country }
  if (record(v) && Array.isArray(v.bbox) && v.bbox.length === 4) {
    const [w, s, e, n] = v.bbox as unknown[]
    if (num(w, -180, 180) && num(e, -180, 180) && num(s, -85, 85) && num(n, -85, 85) && s < n)
      return { bbox: [w, s, e, n] }
  }
  return undefined
}

export function sanitizeMap(group: GroupElement): void {
  const raw = group.map as unknown
  const kept = record(raw) ? region(raw.region) : undefined
  if (!record(raw) || !kept) {
    delete group.map
    return
  }
  const spec: MapSpec = { region: kept }
  if (MAP_PROJECTIONS.includes(raw.projection as never))
    spec.projection = raw.projection as MapSpec['projection']
  const places = (Array.isArray(raw.places) ? raw.places : []).filter(
    (p: unknown): p is NonNullable<MapSpec['places']>[number] =>
      record(p) && name(p.name) && num(p.lat, -90, 90) && num(p.lon, -180, 180),
  )
  const names = new Set<string>()
  const unique = places
    .filter((p) => !names.has(p.name) && names.add(p.name))
    .map(({ name, lat, lon }) => ({ name, lat, lon }))
  if (unique.length) spec.places = unique
  const routes = (Array.isArray(raw.routes) ? raw.routes : [])
    .filter(
      (r: unknown): r is NonNullable<MapSpec['routes']>[number] =>
        record(r) && names.has(r.from as string) && names.has(r.to as string) && r.from !== r.to,
    )
    .map((r) => ({ from: r.from, to: r.to, ...(r.path === 'straight' ? { path: r.path } : {}) }))
  if (routes.length) spec.routes = routes
  const highlights = (Array.isArray(raw.highlights) ? raw.highlights : []).filter(
    (h: unknown): h is string => typeof h === 'string' && /^[A-Z0-9]{3}$/.test(h),
  )
  if (highlights.length) spec.highlights = [...new Set(highlights)]
  if (raw.states === true) spec.states = true
  if (record(raw.colors)) {
    const colors = Object.fromEntries(
      MAP_COLOR_KEYS.filter((k) => isPlainColor((raw.colors as Record<string, unknown>)[k])).map(
        (k) => [k, (raw.colors as Record<string, string>)[k]],
      ),
    )
    if (Object.keys(colors).length) spec.colors = colors
  }
  group.map = spec
}
