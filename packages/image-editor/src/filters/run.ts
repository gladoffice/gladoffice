// SPDX-License-Identifier: Apache-2.0
// The page's side of the filter worker (docs/spec/image-editor.md, Off the page): a filter
// run in a worker of its own, or on the page where none can start (tests, a worker that fails
// to load).
import { isPlatformCancellation } from '@gladoffice/platform'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { blank, type Pixels } from '../pixels'
import type { FilterDef, FilterValues } from './def'
import type { FilterRequest } from './filter.worker'

/** whether `def` can run in the filter worker here */
export const inWorker = (def: FilterDef): boolean => !!def.file && typeof Worker !== 'undefined'

/**
 * `def` with `values` on `src`, as new pixels: in a filter worker (a copy of `src` goes in,
 * transferred) or on the page. Aborting `signal` terminates the worker and rejects as a
 * cancellation; `progress` hears the share done.
 */
export async function filtered(
  def: FilterDef,
  values: FilterValues,
  src: Pixels,
  signal?: AbortSignal,
  progress?: (share: number) => void,
): Promise<Pixels> {
  signal?.throwIfAborted()
  if (inWorker(def)) {
    const copy: Pixels = { width: src.width, height: src.height, data: src.data.slice() }
    // the data is copied, not transferred: the dialog's next preview sends it again
    const request: FilterRequest = {
      name: def.file!,
      values,
      src: copy,
      ...(def.data ? { data: def.data } : {}),
    }
    try {
      const worker = new Worker(new URL('./filter.worker.ts', import.meta.url), {
        type: 'module',
        name: 'picture-filter',
      })
      const { pixels } = await runWorkerTask<{ pixels: Pixels }>(worker, request, {
        transfer: [copy.data.buffer],
        ...(signal ? { signal } : {}),
        ...(progress ? { progress } : {}),
        failure: 'filter worker failed',
      })
      return pixels
    } catch (error) {
      // a worker that could not load: the page runs it
      if (isPlatformCancellation(error)) throw error
    }
  }
  const dst = blank(src.width, src.height)
  def.render(values, def.data)(src, dst, progress)
  return dst
}
