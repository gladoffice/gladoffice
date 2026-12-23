// SPDX-License-Identifier: Apache-2.0
/** The model a file holds, for the view: a large OBJ read in a worker (docs/spec/viewers.md, 3D model). */
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import {
  loadModel,
  modelStats,
  type LoadedModel,
  type LoadOptions,
  type ModelStats,
} from '@gladoffice/scene3d-core/io'
import { packObj, readObj, unpackObj, type PackedObj } from '@gladoffice/scene3d-core/io/obj'

/** a smaller OBJ is read before a worker would have started */
const OFF_PAGE_BYTES = 1 << 20

export async function readForView(
  bytes: Uint8Array,
  name: string,
  options?: LoadOptions,
): Promise<LoadedModel & { stats: ModelStats }> {
  if (bytes.length < OFF_PAGE_BYTES || !/\.obj$/i.test(name)) {
    const loaded = await loadModel(bytes, name, options)
    return { ...loaded, stats: modelStats(loaded.object) }
  }
  const worker = createTimedWorker<Uint8Array, PackedObj>({
    create: () =>
      typeof Worker === 'undefined'
        ? null
        : new Worker(new URL('./obj.worker.ts', import.meta.url), { type: 'module' }),
    inline: (own) => packObj(readObj(own)).packed,
  })
  try {
    return { ...unpackObj(await worker.run(bytes, {})), animations: [] }
  } finally {
    worker.dispose()
  }
}
