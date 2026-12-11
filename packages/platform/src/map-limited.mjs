// SPDX-License-Identifier: Apache-2.0
// Batches on several cores (docs/spec/native-compute.md, Multi-core batch). Plain JavaScript:
// the web build's config (compressed sizes) loads it in Node, which cannot load a package's
// TypeScript source (apps/web/tests/config-imports.test.ts). Types: map-limited.d.mts.

/** the input bytes a batch holds in flight; a larger file runs alone */
export const BATCH_BYTES = 64 * 2 ** 20

export async function mapLimited(items, limit, run, { signal, weigh, budget = BATCH_BYTES } = {}) {
  const results = new Array(items.length)
  let next = 0
  let failed = false
  // admissions in item order: a heavy item waits for room, and nothing after it starts first
  let admitted = Promise.resolve()
  let inFlight = 0
  let freed
  const admit = (weight) =>
    (admitted = admitted.then(async () => {
      while (inFlight > 0 && inFlight + weight > budget) await new Promise((r) => (freed = r))
      inFlight += weight
    }))
  const release = (weight) => {
    inFlight -= weight
    freed?.()
    freed = undefined
  }
  const lane = async () => {
    while (!failed && !signal?.aborted && next < items.length) {
      const index = next++
      const weight = weigh ? weigh(items[index]) : 0
      await admit(weight)
      if (signal?.aborted) return release(weight)
      try {
        results[index] = await run(items[index], index)
      } catch (error) {
        failed = true
        throw error
      } finally {
        release(weight)
      }
    }
  }
  const lanes = Math.max(1, Math.min(Math.floor(limit) || 1, items.length))
  await Promise.all(Array.from({ length: lanes }, lane))
  return results
}

// The one rule for how many workers or files run at once, for every pool (batches here,
// OCR's pages in @gladoffice/ocr): the cores they may use, the memory they may take, a cap.
export function workerCount({
  cores,
  memoryGb,
  jobMb,
  coreShare = 1,
  spareCores = 0,
  memoryShare = 1,
  max = 4,
  unknownMemory = 2,
  jobs = Infinity,
}) {
  const byCores = Math.floor((Math.max(1, cores || 1) - spareCores) * coreShare)
  // Firefox and Safari tell no memory: a phone among them must not get four
  const byMemory = memoryGb ? Math.floor((memoryGb * 1024 * memoryShare) / jobMb) : unknownMemory
  return Math.max(1, Math.min(jobs, byCores, byMemory, max))
}

export function batchLimit(
  cores = globalThis.navigator?.hardwareConcurrency ?? 1,
  memoryGb = globalThis.navigator?.deviceMemory,
) {
  return workerCount({ cores, memoryGb, coreShare: 1 / 2, jobMb: 2048 })
}
