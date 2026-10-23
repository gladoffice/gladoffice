// SPDX-License-Identifier: Apache-2.0
/**
 * Brotli ceilings (quality 11) for each served library file alone
 * (docs/spec/music-library.md, Served files). Sized for about 2,000 pieces; a file that
 * outgrows one is trimmed or split, never given a larger ceiling.
 */
export const LIBRARY_BUDGETS = {
  catalog: 64 * 1024,
  search: 96 * 1024,
  names: 128 * 1024,
} as const

/** The budget of a file below `library/`, or undefined for a piece file. */
export function libraryBudget(path: string): number | undefined {
  if (path === 'catalog.json') return LIBRARY_BUDGETS.catalog
  if (path === 'search.json') return LIBRARY_BUDGETS.search
  if (/^i18n\/[\w-]+\.json$/.test(path)) return LIBRARY_BUDGETS.names
  return undefined
}
