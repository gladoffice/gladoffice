// SPDX-License-Identifier: Apache-2.0
// A large input's digest in the worker (content-digest.ts), loaded on the first such digest.
import { createTimedWorker } from './timed-worker'
import { yieldToMain } from './yield-to-main'
import { digestSlices } from './content-digest-job'

const SLICE_BYTES = 1 << 20
/** the page copies slices for this long before it yields */
const SLICE_BUDGET_MS = 8

const worker = createTimedWorker<{ slices: ArrayBuffer[] }, string>({
  create: () =>
    typeof Worker === 'undefined'
      ? null
      : new Worker(new URL('./content-digest.worker.ts', import.meta.url), { type: 'module' }),
  inline: digestSlices,
})

export async function digestOffPage(bytes: Uint8Array): Promise<string> {
  const slices: ArrayBuffer[] = []
  let started = performance.now()
  for (let at = 0; at < bytes.byteLength; at += SLICE_BYTES) {
    if (performance.now() - started >= SLICE_BUDGET_MS) {
      await yieldToMain()
      started = performance.now()
    }
    slices.push(bytes.slice(at, at + SLICE_BYTES).buffer)
  }
  return worker
    .run({ slices }, { transfer: slices })
    .catch(() => digestSlices({ slices: [bytes.slice().buffer] }))
}
