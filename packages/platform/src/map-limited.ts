// SPDX-License-Identifier: Apache-2.0
// Batches on several cores (docs/spec/native-compute.md, Multi-core batch).

/**
 * each item's result, in the items' order, with at most `limit` runs at once, started in the
 * items' order; a throw stops new starts and rejects. Once `signal` is aborted nothing more
 * starts and the items that never started have no entry.
 */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  let failed = false
  const lane = async () => {
    while (!failed && !signal?.aborted && next < items.length) {
      const index = next++
      try {
        results[index] = await run(items[index]!, index)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane))
  return results
}

const navigatorInfo = globalThis.navigator as
  | (Navigator & { deviceMemory?: number })
  | undefined

/**
 * how many files a batch processes at once: half the cores, 1 to 4, and at most half the
 * memory in GB where the browser tells it (Chromium's `deviceMemory`, which stops at 8)
 */
export function batchLimit(
  cores = navigatorInfo?.hardwareConcurrency ?? 1,
  memoryGb = navigatorInfo?.deviceMemory,
): number {
  const byCores = Math.min(4, Math.floor(cores / 2))
  const byMemory = memoryGb ? Math.floor(memoryGb / 2) : 4
  return Math.max(1, Math.min(byCores, byMemory))
}
