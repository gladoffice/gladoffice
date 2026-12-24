// SPDX-License-Identifier: Apache-2.0

/**
 * What `JSON.parse(JSON.stringify(value))` gives for document data, without making the text:
 * the strings are shared, so a deck's pictures (data URLs, tens of MB) cost nothing
 * (docs/spec/pptx-mapping.md, Saving onto the original).
 */
export function plainCopy<T>(value: T): T
export function plainCopy(value: unknown): unknown {
  // as JSON writes them: NaN and the infinities are null, -0 is 0
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : null
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => plainCopy(item) ?? null)
  const entries = Object.entries(value).filter(([, item]) => item !== undefined)
  for (const entry of entries) entry[1] = plainCopy(entry[1])
  return Object.fromEntries(entries)
}
