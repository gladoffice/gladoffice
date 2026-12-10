// SPDX-License-Identifier: Apache-2.0
// Types for map-limited.mjs.

/**
 * each item's result, in the items' order, with at most `limit` runs at once, started in the
 * items' order; a throw stops new starts and rejects. Once `signal` is aborted nothing more
 * starts and the items that never started have no entry.
 */
export function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]>

/**
 * how many files a batch processes at once: half the cores, 1 to 4, and at most half the
 * memory in GB where the browser tells it (Chromium's `deviceMemory`, a rounded value)
 */
export function batchLimit(cores?: number, memoryGb?: number): number
