// SPDX-License-Identifier: Apache-2.0
// The gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates › Gallery
// filters): a template's `styles` are the picker's styles, its `looks` the templates' own
// layout and visual traits (template-semantics.md, Styles and looks).
import type { TemplateMeta } from '../types'

export interface LookChoice {
  id: string
  /** the look's name in the reader's language */
  name: string
  /** templates with this look among those the other filters keep */
  count: number
}

/** The templates with any of `looks`; every template when none is chosen. */
export function withLooks(list: TemplateMeta[], looks: readonly string[]): TemplateMeta[] {
  if (!looks.length) return list
  const chosen = new Set(looks)
  return list.filter((meta) => meta.looks?.some((id) => chosen.has(id)))
}

/** The templates in `style`; every template without one. */
export function withStyle(list: TemplateMeta[], style: string | undefined): TemplateMeta[] {
  return style ? list.filter((meta) => meta.styles?.includes(style)) : list
}

/** How many of `list` have each style or look id. */
export function countIds(list: TemplateMeta[], key: 'styles' | 'looks'): Map<string, number> {
  const counts = new Map<string, number>()
  for (const meta of list)
    for (const id of meta[key] ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}

/**
 * The looks to offer: those with a name and a count, most used first, then by name; the
 * chosen ones stay listed (at 0) so they can be unticked.
 */
export function lookChoices(
  counts: Map<string, number>,
  names: Record<string, string>,
  locale?: string,
  chosen: readonly string[] = [],
): LookChoice[] {
  const ids = new Set([...counts.keys(), ...chosen])
  return [...ids]
    .flatMap((id) => (names[id] ? [{ id, name: names[id], count: counts.get(id) ?? 0 }] : []))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale))
}
