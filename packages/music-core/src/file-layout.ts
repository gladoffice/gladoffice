// SPDX-License-Identifier: Apache-2.0
/** How `.gladmusic` and `.gladsound` lay out their JSON (docs/format: Layout). */

/** A number as JSON writes it, with float noise rounded off. */
export function num(value: number): string {
  return JSON.stringify(Math.round(value * 1e6) / 1e6)
}

/** A bar object: always opened, one key per line, each string on its line. */
export class BarObject {
  constructor(readonly entries: [string, string][]) {}
}

/** An `extensions` object or a kept voice: written as it is, its numbers as JSON writes them. */
export class Verbatim {
  constructor(readonly value: object) {}
}

const WIDTH = 96

/** One line; `exact` writes numbers as JSON writes them (an `extensions` object). */
function inline(value: unknown, exact = false): string {
  if (typeof value === 'number' && !exact) return num(value)
  if (value instanceof Verbatim) return inline(value.value, true)
  if (Array.isArray(value)) return `[${value.map((v) => inline(v, exact)).join(', ')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${JSON.stringify(k)}: ${inline(v, exact)}`)
      .join(', ')}}`
  return JSON.stringify(value)
}

/** Whether the value holds bar objects, which always open up. */
const holdsBars = (value: unknown): boolean =>
  value instanceof BarObject ||
  (Array.isArray(value) && value.some(holdsBars)) ||
  (!!value &&
    typeof value === 'object' &&
    !(value instanceof Verbatim) &&
    Object.values(value).some(holdsBars))

/**
 * Objects that fit in 96 characters on one line; an array's elements each on a line of
 * its own; a bar object one key per line, and what holds one opened up.
 */
export function pretty(value: unknown, indent: string, prefix: number, exact = false): string {
  if (value instanceof Verbatim) return pretty(value.value, indent, prefix, true)
  if (!value || typeof value !== 'object') return inline(value, exact)
  const inner = `${indent}  `
  if (value instanceof BarObject)
    return `{\n${value.entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n${indent}}`
  const bars = holdsBars(value)
  if (!bars) {
    const flat = inline(value, exact)
    if (flat.length + indent.length + prefix <= WIDTH) return flat
  }
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    const rows = value.map(
      (v) => inner + (holdsBars(v) ? pretty(v, inner, 0, exact) : inline(v, exact)),
    )
    return `[\n${rows.join(',\n')}\n${indent}]`
  }
  const rows = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      const key = `${JSON.stringify(k)}: `
      return inner + key + pretty(v, inner, key.length, exact)
    })
  return rows.length ? `{\n${rows.join(',\n')}\n${indent}}` : '{}'
}
