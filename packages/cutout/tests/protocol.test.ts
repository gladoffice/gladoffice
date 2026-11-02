// SPDX-License-Identifier: Apache-2.0
// The one-click cut-out's worker protocol (docs/spec/editors.md, Remove Background).
import { describe, expect, it, vi } from 'vitest'
import { MODEL_SIZE } from '../src/mask'
import {
  cutoutHandler,
  download,
  pieceUrls,
  type CutReply,
  type CutRequest,
  type Runtime,
} from '../src/protocol'

const request = (id: number): CutRequest => ({
  type: 'cut',
  id,
  folder: 'https://example.test/cutout/abc/',
  width: 4,
  height: 2,
  data: new Uint8ClampedArray(4 * 2 * 4).fill(200),
})

/** a stub model: the subject is the right half of its input */
const stub: Runtime = {
  backend: 'stub',
  async run(input, size) {
    expect(input).toHaveLength(3 * size * size)
    return Array.from({ length: size * size }, (_, i) => (i % size >= size / 2 ? 1 : 0))
  },
}

describe('cut-out worker protocol', () => {
  it('reports the download, then answers with a mask the size of the picture', async () => {
    const replies: CutReply[] = []
    const open = vi.fn(
      async (_folder: string, progress: (loaded: number, total: number) => void) => {
        progress(5, 10)
        progress(10, 10)
        return stub
      },
    )
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    await handle(request(1))
    await handle(request(2))
    // the runtime opens once and is kept
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0]![0]).toBe('https://example.test/cutout/abc/')
    expect(replies.slice(0, 2)).toEqual([
      { type: 'progress', id: 1, loaded: 5, total: 10 },
      { type: 'progress', id: 1, loaded: 10, total: 10 },
    ])
    const mask = replies[2]!
    expect(mask.type).toBe('mask')
    if (mask.type !== 'mask') return
    expect(mask.backend).toBe('stub')
    expect([...mask.mask]).toEqual([0, 0, 255, 255, 0, 0, 255, 255])
    expect(replies[3]).toMatchObject({ type: 'mask', id: 2 })
  })

  it('reports a failure and opens again on the next request', async () => {
    const replies: CutReply[] = []
    const open = vi.fn().mockRejectedValueOnce(new Error('no runtime')).mockResolvedValue(stub)
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    await handle(request(1))
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'no runtime' }])
    await handle(request(2))
    expect(open).toHaveBeenCalledTimes(2)
    expect(replies[1]).toMatchObject({ type: 'mask', id: 2 })
  })

  it('feeds the model at its input size', async () => {
    const run = vi.fn(stub.run)
    await cutoutHandler(
      async () => ({ ...stub, run }),
      () => {},
    )(request(1))
    expect(run.mock.calls[0]![1]).toBe(MODEL_SIZE)
  })

  it('downloads a file in pieces and joins them, counting bytes', async () => {
    const files: Record<string, number[]> = {
      'https://x/a.0.wasm': [1, 2],
      'https://x/a.1.wasm': [3],
    }
    const fetcher = (async (url: string) =>
      new Response(new Uint8Array(files[url]!), {
        headers: { 'content-type': 'application/wasm' },
      })) as typeof fetch
    let count = 0
    const bytes = await download(
      pieceUrls('https://x/', 'a.wasm', { 'a.wasm': [2, 1] }),
      (n) => (count += n),
      fetcher,
    )
    expect([...bytes]).toEqual([1, 2, 3])
    expect(count).toBe(3)
    expect(pieceUrls('https://x/', 'm.onnx', { 'm.onnx': [9] })).toEqual(['https://x/m.onnx'])
  })

  it('never takes the host fallback page or an error for a file', async () => {
    const page = (async () =>
      new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })) as typeof fetch
    await expect(download(['https://x/m.onnx'], () => {}, page)).rejects.toThrow()
    const missing = (async () => new Response(null, { status: 404 })) as typeof fetch
    await expect(download(['https://x/m.onnx'], () => {}, missing)).rejects.toThrow()
  })
})
