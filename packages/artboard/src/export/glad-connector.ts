// SPDX-License-Identifier: Apache-2.0

/** a page's length over a px: no bend lies farther out */
const MAX_BEND = 1e5

/** a connector from a file: its kind, flags, bend and glued ends, nothing else */
export function validConnector(c: unknown): boolean {
  if (!c || typeof c !== 'object') return false
  const o = c as Record<string, unknown>
  const end = (e: unknown) => {
    if (e === undefined) return true
    const v = e as { id?: unknown; site?: unknown } | null
    return (
      !!v &&
      typeof v.id === 'string' &&
      Number.isInteger(v.site) &&
      (v.site as number) >= 0 &&
      (v.site as number) < 64
    )
  }
  const flag = (v: unknown) => v === undefined || typeof v === 'boolean'
  return (
    ['straight', 'elbow', 'curved'].includes(o.kind as string) &&
    flag(o.vertical) &&
    (o.bend === undefined || (Number.isFinite(o.bend) && Math.abs(o.bend as number) <= MAX_BEND)) &&
    flag(o.flipH) &&
    flag(o.flipV) &&
    end(o.start) &&
    end(o.end)
  )
}
