// SPDX-License-Identifier: Apache-2.0
// The order of Home's recent files (docs/spec/shell.md, Recent files).
import type { OfficeFile } from '@gladoffice/platform'

export type RecentSort = 'date' | 'name'

/**
 * Starred files first, then the rest; each group last opened first (the platform's
 * order) or by name in the interface language's collation.
 */
export function orderRecent(
  files: OfficeFile[],
  { sort, starred, lang }: { sort: RecentSort; starred: string[]; lang: string },
): OfficeFile[] {
  const stars = new Set(starred)
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' })
  const sorted =
    sort === 'name' ? [...files].sort((a, b) => collator.compare(a.name, b.name)) : files
  return [
    ...sorted.filter((file) => stars.has(file.id)),
    ...sorted.filter((file) => !stars.has(file.id)),
  ]
}

/** The stars whose file is still in the list. */
export const keptStars = (starred: string[], files: OfficeFile[]): string[] =>
  starred.filter((id) => files.some((file) => file.id === id))
