// SPDX-License-Identifier: Apache-2.0
// The filter worker (docs/spec/image-editor.md, Off the page): one filter run each, a
// preview's or OK's, terminated when it is done or cancelled (@gladoffice/platform/worker-task).
// The layer's copy comes in transferred and the result goes back transferred.
import { wholePercents } from '@gladoffice/platform/worker-task'
import { blank, type Pixels } from '../pixels'
import type { FilterData, FilterValues } from './def'
import { loadFilter } from './load'

export interface FilterRequest {
  /** the filter's module, `src/filters/<name>.ts` */
  name: string
  values: FilterValues
  src: Pixels
  /** the filter's data (FilterDef.data) */
  data?: FilterData
}

/** the filter's result on the request's pixels; `progress` hears the share done */
export async function runFilter(
  request: FilterRequest,
  progress?: (share: number) => void,
): Promise<Pixels> {
  const def = await loadFilter(request.name)
  if (def.patchFill) {
    const [scratches, { inpaint }, { useDetector }] = await Promise.all([
      import('../photo/scratches'),
      import('../patchmatch'),
      import('./remove-scratches'),
    ])
    scratches.usePatchFill(inpaint)
    // its two functions by name: the dead-code check does not follow a whole module passed on
    useDetector({ findDefects: scratches.findDefects, fillDefects: scratches.fillDefects })
  }
  if (def.workerOnly) await import('../photo/worker-pixels')
  const dst = blank(request.src.width, request.src.height)
  def.render(request.values, request.data)(request.src, dst, progress)
  return dst
}

// the worker scope's class, looked up so that the page's tests can import this file
const WorkerScope = (globalThis as { WorkerGlobalScope?: abstract new () => object })
  .WorkerGlobalScope
if (WorkerScope && self instanceof WorkerScope)
  self.onmessage = async (event: MessageEvent<FilterRequest>) => {
    try {
      const pixels = await runFilter(
        event.data,
        wholePercents((share) => self.postMessage({ progress: share })),
      )
      self.postMessage({ pixels }, { transfer: [pixels.data.buffer] })
    } catch (error) {
      self.postMessage({ error: String(error) })
    }
  }
