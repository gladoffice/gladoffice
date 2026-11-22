// SPDX-License-Identifier: Apache-2.0
import type { ComparisonFile } from './host'

/** The files Review › Compare reads, and so Version history's Compare (version-history.md). */
export const COMPARE_EXTENSIONS = ['docx', 'docm', 'dotx', 'dotm']

/**
 * The file Compare reads: a version the shell handed over (docs/spec/version-history.md),
 * once, else the one the user picks.
 */
export function comparisonSource(pick: () => Promise<ComparisonFile | null>) {
  let queued: ComparisonFile | undefined
  return {
    pick(): Promise<ComparisonFile | null> {
      const file = queued
      queued = undefined
      return file ? Promise.resolve(file) : pick()
    },
    queue(file: ComparisonFile): void {
      queued = file
    },
  }
}
