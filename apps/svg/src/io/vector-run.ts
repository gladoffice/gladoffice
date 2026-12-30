// SPDX-License-Identifier: Apache-2.0
// The page's side of Import Illustrator or PDF: the file goes to an import worker of its own;
// aborting `signal` terminates it (svg-editor.md, Import of .ai and PDF).
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import type { VectorImport } from './vector-file'
import type { VectorRequest } from './vector-worker'

export async function runVectorImport(
  request: VectorRequest,
  signal?: AbortSignal,
): Promise<VectorImport> {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./vector-worker.ts', import.meta.url), {
    type: 'module',
    name: 'vector-import',
  })
  const { result } = await runWorkerTask<{ result: VectorImport }>(worker, request, {
    transfer: [request.bytes.buffer],
    ...(signal ? { signal } : {}),
    failure: 'the import worker failed',
  })
  return result
}
