// SPDX-License-Identifier: Apache-2.0
export declare const LIBRARY_BUDGETS: { catalog: number; search: number; names: number; terms: number }
export declare function libraryBudget(path: string): number | undefined
export declare function musicLibraryErrors(
  files: { path: string; brotli?: number }[],
  pieces: string[] | null,
): string[]
