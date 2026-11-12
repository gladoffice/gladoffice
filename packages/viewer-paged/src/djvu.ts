// SPDX-License-Identifier: Apache-2.0
/**
 * A DjVu document as a `PagedDocument` (docs/spec/viewers.md, Fixed-page documents › DjVu):
 * the decoder runs in a worker, one page at a time; each page comes back as RGBA pixels and
 * is put on a canvas in its box.
 */
import type { DjvuBitmap, DjvuErrorCode, OpenDjvu } from './djvu-decoder'
import { djvuServer, type Answer, type Opened, type Request } from './djvu-server'
import { PagedError, type PagedDocument, type Raster } from './paged'

/** Save As draws DjVu pages at their own resolution, at most this */
const MAX_RASTER_DPI = 300

/** how the document talks to its decoder */
export interface DjvuChannel {
  call(request: Request): Promise<unknown>
  close(): void
}

/** the decoder in its own worker */
function workerChannel(): DjvuChannel {
  const worker = new Worker(new URL('./djvu-worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  let next = 0
  worker.onmessage = (event: MessageEvent<Answer>) => {
    const answer = event.data
    const entry = waiting.get(answer.id)
    waiting.delete(answer.id)
    if (!entry) return
    if ('error' in answer)
      entry.reject(Object.assign(new Error(answer.error.message), answer.error))
    else entry.resolve(answer.result)
  }
  worker.onerror = () => {
    for (const entry of waiting.values()) entry.reject(new Error('The DjVu decoder stopped.'))
    waiting.clear()
  }
  return {
    call(request) {
      const id = next++
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        worker.postMessage({ ...request, id })
      })
    },
    close: () => worker.terminate(),
  }
}

/** the decoder in this thread (tests, or where workers are missing) */
export function directChannel(load: () => Promise<OpenDjvu>): DjvuChannel {
  const serve = djvuServer(load)
  let next = 0
  return {
    async call(request) {
      const { answer } = await serve({ ...request, id: next++ })
      if ('error' in answer) throw Object.assign(new Error(answer.error.message), answer.error)
      return answer.result
    },
    close() {},
  }
}

/** the decoder's code survives the worker boundary, where `instanceof` does not */
const isIndirect = (error: unknown) =>
  (error as { code?: DjvuErrorCode } | undefined)?.code === 'indirect'

export async function openDjvuDocument(
  bytes: Uint8Array,
  channel: DjvuChannel = workerChannel(),
): Promise<PagedDocument> {
  let opened: Opened
  try {
    opened = (await channel.call({ op: 'open', bytes })) as Opened
  } catch (error) {
    channel.close()
    throw new PagedError(isIndirect(error) ? 'djvuIndirect' : 'notPaged', { cause: error })
  }
  const info = (index: number) => {
    const page = opened.pages[index]
    if (!page) throw new Error(`There is no page ${index + 1}.`)
    return { ...page, dpi: page.dpi > 0 ? page.dpi : 300 }
  }
  const render = (index: number, scale: number) =>
    channel.call({ op: 'render', index, scale }) as Promise<DjvuBitmap>

  return {
    format: 'djvu',
    pageCount: opened.pageCount,
    pageSize(index) {
      const { width, height, dpi } = info(index)
      return { width: (width * 96) / dpi, height: (height * 96) / dpi }
    },
    async draw(index, box, scale) {
      const { dpi } = info(index)
      const ratio = (globalThis.devicePixelRatio || 1) * scale * (96 / dpi)
      const bitmap = await render(index, Math.min(1, ratio))
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.style.display = 'block'
      canvas.style.width = '100%'
      canvas.style.height = '100%'
      if (typeof ImageData !== 'undefined') {
        const pixels = new Uint8ClampedArray(
          bitmap.rgba.buffer as ArrayBuffer,
          bitmap.rgba.byteOffset,
          bitmap.rgba.byteLength,
        )
        canvas
          .getContext('2d')
          ?.putImageData(new ImageData(pixels, bitmap.width, bitmap.height), 0, 0)
      }
      box.append(canvas)
      return () => {
        canvas.width = 0
        canvas.height = 0
        canvas.remove()
      }
    },
    async raster(index): Promise<Raster> {
      const { width, dpi } = info(index)
      const bitmap = await render(index, Math.min(1, MAX_RASTER_DPI / dpi))
      const data = new Uint8ClampedArray(
        bitmap.rgba.buffer,
        bitmap.rgba.byteOffset,
        bitmap.rgba.byteLength,
      )
      return { width: bitmap.width, height: bitmap.height, data, dpi: (dpi * bitmap.width) / width }
    },
    text: async (index) => (await channel.call({ op: 'text', index })) as string,
    close: () => channel.close(),
  }
}
