// SPDX-License-Identifier: Apache-2.0
// The page's side of formats.worker.ts: a pool of format workers, the first started on the first
// request and kept, more while a batch keeps them all busy (docs/spec/native-compute.md,
// Multi-core batch). Pixels come back transferred (docs/spec/image-editor.md, Off the page).
import { batchLimit } from '@gladoffice/platform/map-limited'
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'
import { packed, unpacked } from '../rest'
import type { FormatReply, FormatRequest } from './formats.worker'

interface Lane {
  worker: Worker
  jobs: Set<number>
  idle?: ReturnType<typeof setTimeout>
}

/** how long a worker beyond the first stays without work before it closes */
const IDLE_MS = 10_000

const lanes: Lane[] = []
let next = 1
const waiting = new Map<number, { resolve(reply: FormatReply): void; reject(error: Error): void }>()

function close(lane: Lane): void {
  clearTimeout(lane.idle)
  lane.worker.terminate()
  // a crashed lane may close twice (its error, then its idle timer): only once from the list
  const at = lanes.indexOf(lane)
  if (at >= 0) lanes.splice(at, 1)
}

function start(): Lane {
  const lane: Lane = {
    worker: new Worker(new URL('./formats.worker.ts', import.meta.url), { type: 'module' }),
    jobs: new Set(),
  }
  lane.worker.onmessage = (
    event: MessageEvent<{ id: number; reply?: FormatReply; error?: string }>,
  ) => {
    const { id } = event.data
    const done = waiting.get(id)
    waiting.delete(id)
    lane.jobs.delete(id)
    if (lane.jobs.size === 0 && isStaleChunkError(event.data.error)) close(lane)
    else if (lane.jobs.size === 0 && lane !== lanes[0])
      lane.idle = setTimeout(() => close(lane), IDLE_MS)
    const { reply } = event.data
    if (reply)
      done?.resolve('layers' in reply ? { ...reply, layers: unpacked(reply.layers) } : reply)
    else done?.reject(new Error(event.data.error ?? 'the picture format failed'))
  }
  lane.worker.onerror = (event) => {
    for (const id of lane.jobs) {
      waiting.get(id)?.reject(new Error(event.message || 'the picture format failed'))
      waiting.delete(id)
    }
    close(lane)
  }
  lanes.push(lane)
  return lane
}

/** an idle worker, else a new one while under the batch limit, else the least busy */
function pick(): Lane {
  const idle = lanes.find((lane) => lane.jobs.size === 0)
  if (idle) return idle
  if (lanes.length < batchLimit()) return start()
  return lanes.reduce((least, lane) => (lane.jobs.size < least.jobs.size ? lane : least))
}

/** `transfer`: buffers (and a bitmap) the request hands over instead of copying */
export function runFormat<T extends FormatReply>(
  request: FormatRequest,
  transfer: Transferable[] = [],
): Promise<T> {
  const lane = pick()
  clearTimeout(lane.idle)
  const id = next++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (reply: FormatReply) => void, reject })
    lane.jobs.add(id)
    const sent = 'layers' in request ? { ...request, layers: packed(request.layers) } : request
    lane.worker.postMessage({ id, request: sent }, transfer)
  })
}
