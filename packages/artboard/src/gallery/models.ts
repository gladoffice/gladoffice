// SPDX-License-Identifier: Apache-2.0
// The gallery's model filter (docs/spec/shell.md, Home › Templates › Gallery filters): the
// authors ("Made with") of the templates, any of them; an author ending in " O" is old (made
// before 2026-10-08).
import type { TemplateMeta } from '../types'
import type { LookChoice } from './looks'

/** Whether an author carries the old mark (" O" at the end). */
export const isOldAuthor = (author: string) => /\S O$/.test(author)

/** The templates by any of `authors`; every template when none is chosen. */
export function withAuthors(list: TemplateMeta[], authors: readonly string[]): TemplateMeta[] {
  if (!authors.length) return list
  const chosen = new Set(authors)
  return list.filter((meta) => !!meta.author && chosen.has(meta.author))
}

/**
 * The authors to offer over `list` with their template counts, the newest model names first
 * (reverse order of their names); the chosen ones stay listed (at 0) so they can be unticked.
 */
export function authorChoices(list: TemplateMeta[], chosen: readonly string[] = []): LookChoice[] {
  const counts = new Map<string, number>()
  for (const { author } of list) if (author) counts.set(author, (counts.get(author) ?? 0) + 1)
  for (const author of chosen) if (!counts.has(author)) counts.set(author, 0)
  return [...counts]
    .map(([id, count]) => ({ id, name: id, count }))
    .sort((a, b) => b.id.localeCompare(a.id))
}
