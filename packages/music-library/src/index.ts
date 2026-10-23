// SPDX-License-Identifier: Apache-2.0
// The music library's data, facets and search (docs/spec/music-library.md); the view is
// `@gladoffice/music-library/view`, loaded on first open.
export * from './catalog'
export * from './facets'
export * from './search'
export { LIBRARY_BUDGETS, libraryBudget } from './budgets'
export { LibraryFiles, musicLibraryBase, musicLibraryUrl, type Fetcher } from './files'
export { queryLibrary, type LibraryQuery, type LibraryResult } from './query'
