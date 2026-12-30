// SPDX-License-Identifier: Apache-2.0
// The gallery's Style, Looks, Motion and Tag filters (docs/spec/shell.md, Home › Templates › Gallery
// filters): a template's `styles` are the picker's styles, its `looks` the templates' own
// layout and visual traits (template-semantics.md, Styles and looks), its `motions` how an
// animated one moves (Motions there).
import { t } from '../i18n'
import { FLY_THROUGH_FEATURE_NAMES, FLY_THROUGH_KIND_NAMES } from '../fly-through/names'
import { flyThroughLookId } from '../fly-through/looks'
import { LOOK_GROUPS } from './look-groups'
import type { TemplateMeta } from '../types'

export interface LookChoice {
  id: string
  /** the look's name in the reader's language */
  name: string
  /** templates with this look among those the other filters keep */
  count: number
  /** a group heading, not a look: pressing it chooses these looks together (`groupLookChoices`) */
  members?: string[]
}

/** The templates with any of the `chosen` looks or motions; every template when none is chosen. */
export function withLooks(
  list: TemplateMeta[],
  chosen: readonly string[],
  key: 'looks' | 'motions' = 'looks',
): TemplateMeta[] {
  if (!chosen.length) return list
  const ids = new Set(chosen)
  return list.filter((meta) => meta[key]?.some((id) => ids.has(id)))
}

/**
 * The names of the fly-through looks, which the look files do not hold: the name the Fly-through
 * mode shows for the kind, then the features' names, in the interface's language
 * (fly-through/looks.ts).
 */
export function flyThroughLookNames(): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...FLY_THROUGH_KIND_NAMES, ...FLY_THROUGH_FEATURE_NAMES }).map(([id, key]) => [
      flyThroughLookId(id),
      t(key),
    ]),
  )
}

/**
 * `choices` (the looks to offer, most used first) under their group headings, in the order of
 * `LOOK_GROUPS`; a group with no look to offer has no heading, and a look in no group follows
 * the groups. A heading has the ids of the looks listed under it as its `members`.
 */
export function groupLookChoices(choices: LookChoice[]): LookChoice[] {
  const grouped = new Set<string>()
  const out = LOOK_GROUPS.flatMap((group) => {
    const members = choices.filter((choice) => group.looks.includes(choice.id))
    for (const { id } of members) grouped.add(id)
    return members.length
      ? [
          {
            id: `group-${group.id}`,
            name: t(group.name),
            count: 0,
            members: members.map((m) => m.id),
          },
          ...members,
        ]
      : []
  })
  return [...out, ...choices.filter(({ id }) => !grouped.has(id))]
}

/** The templates in `style`; every template without one. */
export function withStyle(list: TemplateMeta[], style: string | undefined): TemplateMeta[] {
  return style ? list.filter((meta) => meta.styles?.includes(style)) : list
}

/** How many of `list` have each style, look or motion id. */
export function countIds(
  list: TemplateMeta[],
  key: 'styles' | 'looks' | 'motions',
): Map<string, number> {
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

/**
 * The templates with `tag` among their own tags or their translated ones (`translated`: id →
 * the search data's i18n tags), ignoring case; every template without a tag.
 */
export function withTag(
  list: TemplateMeta[],
  tag: string | undefined,
  translated: Record<string, string[] | undefined> = {},
): TemplateMeta[] {
  if (!tag) return list
  const wanted = tag.toLowerCase()
  const has = (tags: string[] | undefined) => !!tags?.some((t) => t.toLowerCase() === wanted)
  return list.filter((meta) => has(meta.tags) || has(translated[meta.id]))
}
