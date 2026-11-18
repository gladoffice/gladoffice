// SPDX-License-Identifier: Apache-2.0
// The Animate panel's search over its catalogue rows (docs/spec/editors.md, Animate panel).
import { GROUP_LABEL, type CatalogueRow } from './catalogue'

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The rows matching a query: every word of it in the label or the description, in the UI
 * language (`translate`) or in English, or in the id; accents and case ignored.
 */
export function searchRows(
  rows: readonly CatalogueRow[],
  query: string,
  translate: (key: string) => string,
): CatalogueRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...rows]
  return rows.filter((r) => {
    const hay = fold(
      [
        r.id,
        r.label,
        r.description,
        translate(r.label),
        translate(r.description),
        GROUP_LABEL[r.group],
        translate(GROUP_LABEL[r.group]),
      ].join('\n'),
    )
    return words.every((w) => hay.includes(w))
  })
}
