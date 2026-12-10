// SPDX-License-Identifier: Apache-2.0
// Types for map-limited.mjs.

/** the input bytes a batch holds in flight; a larger file runs alone */
export const BATCH_BYTES: number

export interface MapLimitedOptions<T> {
  /** once aborted nothing more starts; the items that never started have no entry */
  signal?: AbortSignal | undefined
  /** an item's weight (its bytes): the running items' weights stay within `budget` */
  weigh?: ((item: T) => number) | undefined
  /** BATCH_BYTES by default; an item heavier than it runs alone */
  budget?: number | undefined
}

/**
 * each item's result, in the items' order, with at most `limit` runs at once, started in the
 * items' order; a throw stops new starts and rejects.
 */
export function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
  options?: MapLimitedOptions<T>,
): Promise<R[]>

/**
 * how many files a batch processes at once: half the cores, 1 to 4, and at most half the
 * memory in GB where it is known (Chromium's `deviceMemory`, a rounded value; Node's free
 * memory), else 2
 */
export function batchLimit(cores?: number, memoryGb?: number): number
