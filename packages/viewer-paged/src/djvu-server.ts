// SPDX-License-Identifier: Apache-2.0
/**
 * The DjVu decoder's side of the worker protocol (docs/spec/viewers.md, Fixed-page
 * documents › DjVu), shared by the worker and the in-thread channel.
 */
import type { DjvuBitmap, DjvuErrorCode, OpenDjvu } from './djvu-decoder'

export type Request =
  | { op: 'open'; bytes: Uint8Array }
  | { op: 'render'; index: number; scale: number }
  | { op: 'text'; index: number }

export interface Opened {
  pageCount: number
  pages: { width: number; height: number; dpi: number }[]
}

const LETTER = { width: 2550, height: 3300, dpi: 300 }

export type Message = Request & { id: number }
export type Answer =
  | { id: number; result: Opened | DjvuBitmap | string }
  | { id: number; error: { name: string; message: string; code?: DjvuErrorCode } }

/**
 * The decoder's side, in the worker (or in-process in tests): opens the document once and
 * answers one request at a time.
 */
export function djvuServer(load: () => Promise<OpenDjvu>) {
  let decoded: Awaited<ReturnType<OpenDjvu>> | undefined
  let queue: Promise<unknown> = Promise.resolve()
  async function run(request: Request): Promise<Opened | DjvuBitmap | string> {
    if (request.op === 'open') {
      decoded = await (await load())(request.bytes)
      const doc = decoded
      const pages: Opened['pages'] = []
      for (let i = 0; i < doc.pageCount; i++) {
        try {
          pages.push(doc.page(i))
        } catch (error) {
          // one damaged page: it fails when drawn, the others open
          if ((error as { code?: DjvuErrorCode }).code !== 'page') throw error
          pages.push(pages.at(-1) ?? LETTER)
        }
      }
      return { pageCount: doc.pageCount, pages }
    }
    if (!decoded) throw new Error('The document is not open.')
    if (request.op === 'render') return await decoded.render(request.index, request.scale)
    return await decoded.text(request.index)
  }
  return (message: Message): Promise<{ answer: Answer; transfer: Transferable[] }> => {
    const next = queue.then(async () => {
      try {
        const result = await run(message)
        const transfer =
          typeof result === 'object' && 'rgba' in result ? [result.rgba.buffer as ArrayBuffer] : []
        return { answer: { id: message.id, result }, transfer }
      } catch (error) {
        const e = error instanceof Error ? error : new Error(String(error))
        const { code } = e as { code?: DjvuErrorCode }
        return {
          answer: {
            id: message.id,
            error: { name: e.name, message: e.message, ...(code ? { code } : {}) },
          },
          transfer: [],
        }
      }
    })
    queue = next
    return next
  }
}
