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

/**
 * The budget of a file below `library/`, or undefined for a piece file. A shard's files
 * (`video/catalog.json`, `video/search.json`, `video/i18n/<lang>.json`) have the same ceilings.
 */
export function libraryBudget(path) {
  if (/^(?:[\w-]+\/)?catalog\.json$/.test(path)) return LIBRARY_BUDGETS.catalog
  if (/^(?:[\w-]+\/)?search\.json$/.test(path)) return LIBRARY_BUDGETS.search
  if (/^(?:[\w-]+\/)?i18n\/[\w-]+\.json$/.test(path)) return LIBRARY_BUDGETS.names
  if (/^terms\/[\w-]+\.json$/.test(path)) return LIBRARY_BUDGETS.terms
  return undefined
}

/**
 * A library folder's catalogue: its piece ids, the shards' included, and the shards' folders
 * (Served files, `video/`), or null when it has no catalogue. `read(path)` gives a file's
 * JSON below the folder, or undefined when it is missing.
 */
export function libraryCatalogs(read) {
  const main = read('catalog.json')
  if (!main) return null
  const shards = (main.shards ?? []).map((shard) => shard.path)
  const pieces = [main, ...shards.map((path) => read(`${path}catalog.json`))].flatMap(
    (catalog) => catalog?.pieces.map((piece) => piece.id) ?? [],
  )
  return { pieces, shards }
}

/**
 * What a build's music library folder lacks or carries over budget: `files` as
 * `{ path, brotli }` below it (Brotli measured for the index files only), `pieces` the
 * catalogue's piece ids (the shards' too), or null when it has no catalogue, and `shards`
 * the shards' folders the catalogue names.
 */
export function musicLibraryErrors(files, pieces, shards = []) {
  if (!pieces) return ['Missing the music library (catalog.json in dist-music/, or in music/ beside the template files)']
  const errors = []
  const present = new Set(files.map((file) => file.path))
  for (const path of shards)
    if (!present.has(`${path}catalog.json`))
      errors.push(`The music library misses its shard ${path}catalog.json`)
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
