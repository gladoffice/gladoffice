// SPDX-License-Identifier: Apache-2.0
// Batches on several cores (docs/spec/native-compute.md, Multi-core batch). Plain JavaScript:
// the web build's config (compressed sizes) loads it in Node, which cannot load a package's
// TypeScript source (apps/web/tests/config-imports.test.ts). Types: map-limited.d.mts.

export async function mapLimited(items, limit, run, signal) {
  const results = new Array(items.length)
  let next = 0
  let failed = false
  const lane = async () => {
    while (!failed && !signal?.aborted && next < items.length) {
      const index = next++
      try {
        results[index] = await run(items[index], index)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane))
  return results
}

export function batchLimit(
  cores = globalThis.navigator?.hardwareConcurrency ?? 1,
  memoryGb = globalThis.navigator?.deviceMemory,
) {
  const byCores = Math.min(4, Math.floor(cores / 2))
  const byMemory = memoryGb ? Math.floor(memoryGb / 2) : 4
  return Math.max(1, Math.min(byCores, byMemory))
}
