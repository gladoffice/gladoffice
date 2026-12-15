// SPDX-License-Identifier: Apache-2.0
// The page's side of the filter worker (docs/spec/image-editor.md, Off the page): a filter
// run in a worker of its own, or on the page where none can start (tests, a worker that fails
// to load).
import { aiFillShipped } from '@gladoffice/cutout/folder'
import { isPlatformCancellation } from '@gladoffice/platform'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { blank, type Pixels } from '../pixels'
import type { FilterDef, FilterValues } from './def'
import type { FilterRequest } from './filter.worker'
import type { RunModel } from '../ai-fill'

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

/**
 * OK's, Repeat Filter's and the app op's run of `def`: `filtered`, except that a filter that
 * fills with the patch search (Remove Scratches & Dust) fills with the Smart fill model where
 * the build ships it (docs/spec/image-editor.md, Blur Background and Remove Scratches & Dust,
 * Smart fill of the marks): the worker finds the marks, the page's AI fill fills them.
 * `fill` stands in for the model in tests.
 */
export async function smartFiltered(
  def: FilterDef,
  values: FilterValues,
  src: Pixels,
  signal?: AbortSignal,
  progress?: (share: number) => void,
  fill?: RunModel,
): Promise<Pixels> {
  if (!def.patchFill || !aiFillShipped()) return filtered(def, values, src, signal, progress)
  const half = (from: number) => (share: number) => progress?.(from + share / 2)
  const marks = await filtered(def, { ...values, marksOnly: true }, src, signal, half(0))
  half(0)(1)
  const mask = new Uint8Array(src.width * src.height)
  for (let q = 0; q < mask.length; q++) mask[q] = marks.data[q * 4 + 3] ? 1 : 0
  marks.data.set(src.data)
  try {
    const { fillMarksByAi } = await import('../ai-fill')
    await fillMarksByAi(marks, mask, fill, half(0.5), signal)
    // with no marks no cell ran, so nothing else saw a Cancel made meanwhile
    signal?.throwIfAborted()
    return marks
  } catch (error) {
    signal?.throwIfAborted()
    if (isPlatformCancellation(error)) throw error
    // the model could not load or run (offline before its download, a failing backend)
    return filtered(def, values, src, signal, progress)
  }
}
