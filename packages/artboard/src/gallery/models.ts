// SPDX-License-Identifier: Apache-2.0
// The gallery's model filter (docs/spec/shell.md, Home › Templates › Gallery filters;
// docs/spec/author-names.md): the authors ("Made with") of the templates, any of them, each
// model once, or split by effort.
import type { TemplateMeta } from '../types'
import type { LookChoice } from './looks'

/** the reasoning efforts an author may end with (packages/templates AUTHORING.md) */
const EFFORT = / (minimal|low|medium|high|xhigh|max|unknown)$/

/** The model of an author: the author without its effort, each part of a two-model one. */
export const modelOf = (author: string): string =>
  author
    .split(' + ')
    .map((part) => part.replace(EFFORT, ''))
    .join(' + ')

/** An author that names an effort: one the effort button lists apart. */
export const hasEffort = (author: string): boolean => modelOf(author) !== author

/**
 * The templates by any of `chosen` (a model, or an author with its effort); every template
 * when none is chosen.
 */
export function withAuthors(list: TemplateMeta[], chosen: readonly string[]): TemplateMeta[] {
  if (!chosen.length) return list
  const set = new Set(chosen)
  return list.filter(({ author }) => !!author && (set.has(author) || set.has(modelOf(author))))
}

/**
 * The choices to offer over `list` with their template counts, the newest model names first
 * (reverse order of their names): each model once with its count summed over its efforts, or
 * with `byEffort` each author as written. The chosen ones stay listed (at 0) so they can be
 * unticked.
 */
export function authorChoices(
  list: TemplateMeta[],
  chosen: readonly string[] = [],
  byEffort = false,
): LookChoice[] {
  const counts = new Map<string, number>()
  for (const { author } of list) {
    if (!author) continue
    const id = byEffort ? author : modelOf(author)
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  for (const id of chosen) if (!counts.has(id)) counts.set(id, 0)
  return [...counts]
    .map(([id, count]) => ({ id, name: id, count }))
    .sort((a, b) => b.id.localeCompare(a.id))
}

/**
 * The choice after the effort button turns to `byEffort`: a chosen model becomes its authors
 * in `list`, chosen authors become their models.
 */
export function chosenForEffort(
  list: TemplateMeta[],
  chosen: readonly string[],
  byEffort: boolean,
): string[] {
  if (!byEffort) return [...new Set(chosen.map(modelOf))]
  const authors = [...new Set(list.map(({ author }) => author).filter((a): a is string => !!a))]
  return [
    ...new Set(
      chosen.flatMap((id) => {
        if (hasEffort(id)) return [id]
        const efforts = authors.filter((author) => modelOf(author) === id)
        return efforts.length ? efforts : [id]
      }),
    ),
  ]
}
