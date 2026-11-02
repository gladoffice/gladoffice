// SPDX-License-Identifier: Apache-2.0
// The gallery's Use filter (docs/spec/shell.md, Home › Templates › Gallery filters › Use): a
// template's `uses` are the use cases it is made for, each in one of 15 groups
// (template-semantics.md, Uses). A chosen id is a use case or a whole group.
import { foldDiacritics } from '../search/templateSearch'
import type { TemplateMeta, UseNames } from '../types'
import type { LookChoice } from './looks'

/** a row of the Use filter: a group (`group: true`) or one of its use cases below it */
export interface UseChoice extends LookChoice {
  group?: true
}

/**
 * The templates with any chosen use case or any use case of a chosen group; every template
 * when none is chosen. Without `names` (still loading) a group matches nothing yet.
 */
export function withUses(
  list: TemplateMeta[],
  chosen: readonly string[],
  names: UseNames | null,
): TemplateMeta[] {
  if (!chosen.length) return list
  const set = new Set(chosen)
  return list.filter((meta) =>
    meta.uses?.some((id) => set.has(id) || set.has(names?.uses[id]?.[1] ?? '')),
  )
}

/** How many of `list` have each use case and each group (a template counts once per group). */
export function countUses(list: TemplateMeta[], names: UseNames): Map<string, number> {
  const counts = new Map<string, number>()
  const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1)
  for (const meta of list) {
    const groups = new Set<string>()
    for (const id of meta.uses ?? []) {
      add(id)
      const group = names.uses[id]?.[1]
      if (group) groups.add(group)
    }
    groups.forEach(add)
  }
  return counts
}

/**
 * The rows to offer: the groups with templates, most first then by name, each followed by its
 * use cases with templates, likewise; chosen groups and use cases stay listed (at 0).
 */
export function useChoices(
  counts: Map<string, number>,
  names: UseNames,
  locale?: string,
  chosen: readonly string[] = [],
): UseChoice[] {
  const keep = (id: string) => (counts.get(id) ?? 0) > 0 || chosen.includes(id)
  const order = (a: LookChoice, b: LookChoice) =>
    b.count - a.count || a.name.localeCompare(b.name, locale)
  const row = (id: string, name: string): LookChoice => ({ id, name, count: counts.get(id) ?? 0 })
  const members = new Map<string, LookChoice[]>()
  for (const [id, [name, group]] of Object.entries(names.uses))
    if (keep(id)) members.set(group, [...(members.get(group) ?? []), row(id, name)])
  return Object.entries(names.groups)
    .filter(([id]) => keep(id) || members.has(id))
    .map(([id, name]) => row(id, name))
    .sort(order)
    .flatMap((group) => [
      { ...group, group: true as const },
      ...(members.get(group.id) ?? []).sort(order),
    ])
}

/**
 * The rows whose names match `query` (ignoring case and accents): a matching group with all
 * its use cases, a matching use case under its group.
 */
export function searchUseChoices(choices: UseChoice[], query: string): UseChoice[] {
  const fold = (s: string) => foldDiacritics(s).toLowerCase()
  const q = fold(query.trim())
  if (!q) return choices
  const out: UseChoice[] = []
  let group: UseChoice | undefined
  let groupMatches = false
  for (const choice of choices) {
    if (choice.group) {
      group = choice
      groupMatches = fold(choice.name).includes(q)
      if (groupMatches) out.push(choice)
    } else if (groupMatches || fold(choice.name).includes(q)) {
      if (group && !out.includes(group)) out.push(group)
      out.push(choice)
    }
  }
  return out
}
