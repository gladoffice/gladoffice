// SPDX-License-Identifier: Apache-2.0
/**
 * Brotli ceilings (quality 11) for each served library file alone
 * (docs/spec/music-library.md, Served files). Sized for about 2,000 pieces; a file that
 * outgrows one is trimmed or split, never given a larger ceiling. Shared by the package's
 * tests, the import and tools/check-web-build.mjs.
 */
export const LIBRARY_BUDGETS = {
  catalog: 64 * 1024,
  search: 96 * 1024,
  names: 128 * 1024,
  terms: 16 * 1024,
}

/** The budget of a file below `library/`, or undefined for a piece file. */
export function libraryBudget(path) {
  if (path === 'catalog.json') return LIBRARY_BUDGETS.catalog
  if (path === 'search.json') return LIBRARY_BUDGETS.search
  if (/^i18n\/[\w-]+\.json$/.test(path)) return LIBRARY_BUDGETS.names
  if (/^terms\/[\w-]+\.json$/.test(path)) return LIBRARY_BUDGETS.terms
  return undefined
}

/**
 * What a build's music library folder lacks or carries over budget: `files` as
 * `{ path, brotli }` below it (Brotli measured for the index files only), `pieces` the
 * catalogue's piece ids, or null when it has no catalogue.
 */
export function musicLibraryErrors(files, pieces) {
  if (!pieces) return ['Missing the music library (catalog.json in dist-music/, or in music/ beside the template files)']
  const errors = []
  const present = new Set(files.map((file) => file.path))
  const missing = pieces.filter((id) => !present.has(`pieces/${id}.gladmusic`))
  if (missing.length)
    errors.push(`The music library misses ${missing.length} piece files, such as ${missing[0]}`)
  for (const { path, brotli } of files) {
    const budget = libraryBudget(path)
    if (budget !== undefined && brotli > budget)
      errors.push(
        `music/${path} is ${brotli} bytes Brotli, over its budget of ${budget / 1024} KiB.`,
      )
  }
  return errors
}
