// SPDX-License-Identifier: Apache-2.0
// Linked values (docs/spec/motion/custom-motion-extras.md, 12.10): a Custom motion step's
// `params.link` read. Pure and import-free, for the guide and the validator's twin
// (template-rules/motion-rules.mjs); animation/link.ts resolves the links.

/** the frame fields a link reads and writes */
export const LINK_FIELDS = [
  'x',
  'y',
  'scale',
  'rotate',
  'opacity',
  'rx',
  'ry',
  'sx',
  'sy',
  'blur',
  'saturate',
  'bright',
] as const
type Field = (typeof LINK_FIELDS)[number]
/** each field's value where the source does not move it */
export const LINK_REST: Record<Field, number> = {
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  opacity: 1,
  rx: 0,
  ry: 0,
  sx: 1,
  sy: 1,
  blur: 0,
  saturate: 1,
  bright: 1,
}
/** the ranges of a link's ratio and offset */
export const LINK_RATIO: [number, number] = [-1000, 1000]
const LINK_OFFSET: [number, number] = [-100000, 100000]

export interface Link {
  /** the linked step's field */
  field: Field
  /** the source element and its field */
  id: string
  from: Field
  ratio: number
  offset: number
}

const isField = (v: unknown): v is Field => LINK_FIELDS.includes(v as Field)
const inRange = (v: unknown, [lo, hi]: [number, number]) =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/**
 * `params.link` read: JSON text of `{ field: { from: "id.field", ratio?, offset? } }`; a
 * malformed entry is dropped (the template validator names it: motion-rules.mjs)
 */
export function parseLinks(raw: unknown): Link[] {
  if (typeof raw !== 'string' || !raw) return []
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return []
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return []
  const out: Link[] = []
  for (const [field, spec] of Object.entries(v as Record<string, unknown>)) {
    if (!isField(field) || !spec || typeof spec !== 'object') continue
    const s = spec as Record<string, unknown>
    const at = typeof s.from === 'string' ? s.from.lastIndexOf('.') : -1
    const from = at > 0 ? (s.from as string).slice(at + 1) : ''
    if (!isField(from)) continue
    if (s.ratio !== undefined && !inRange(s.ratio, LINK_RATIO)) continue
    if (s.offset !== undefined && !inRange(s.offset, LINK_OFFSET)) continue
    out.push({
      field,
      id: (s.from as string).slice(0, at),
      from,
      ratio: (s.ratio as number | undefined) ?? 1,
      offset: (s.offset as number | undefined) ?? 0,
    })
  }
  return out
}
