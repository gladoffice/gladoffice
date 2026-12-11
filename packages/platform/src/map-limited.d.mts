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

export interface WorkerCountOptions {
  /** the machine's cores (`hardwareConcurrency`, `availableParallelism()`) */
  cores?: number | undefined
  /** its memory in GB, where known (`deviceMemory`, Node's free memory) */
  memoryGb?: number | undefined
  /** one job's or worker's memory in MB */
  jobMb: number
  /** the share of the cores the pool may use (1/2: half) */
  coreShare?: number
  /** cores kept for the page (OCR keeps 1) */
  spareCores?: number
  /** the share of the memory the pool may take */
  memoryShare?: number
  /** at most this many (4) */
  max?: number
  /** how many when the memory is unknown (2) */
  unknownMemory?: number
  /** never more than the jobs there are */
  jobs?: number
}

/**
 * how many workers or files run at once, for every pool (native-compute.md, Pool sizes): the
 * cores they may use, the memory they may take and the cap; at least 1
 */
export function workerCount(options: WorkerCountOptions): number

/**
 * how many files a batch processes at once: half the cores, 1 to 4, and at most half the
 * memory in GB where it is known (Chromium's `deviceMemory`, a rounded value; Node's free
 * memory), else 2
 */
export function batchLimit(cores?: number, memoryGb?: number): number
