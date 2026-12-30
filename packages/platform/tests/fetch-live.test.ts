// SPDX-License-Identifier: Apache-2.0
// A font file that never comes ends a wait (docs/spec/fonts.md, Late fonts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fetchLive } from '../src/fetch-live'

let chunk: (byte: number) => void
let end: () => void

/** A server that answers with `headers`, then sends what the test sends; it ends on abort. */
function serve(headers: Promise<void> = Promise.resolve()) {
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => {
    const aborted = new Promise<never>((_, reject) =>
      signal!.addEventListener('abort', () => reject(signal!.reason)),
    )
    aborted.catch(() => {})
    const body = new ReadableStream<Uint8Array>({
      start(out) {
        chunk = (byte) => out.enqueue(new Uint8Array([byte]))
        end = () => out.close()
        aborted.catch((reason) => out.error(reason))
      },
    })
    return Promise.race([headers.then(() => new Response(body, { status: 200 })), aborted])
  })
}

const read = async () => new Uint8Array(await (await fetchLive('/a.woff2', 1000)).arrayBuffer())

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('a server that never answers is given up', async () => {
  serve(new Promise(() => {}))
  const failed = expect(read()).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(1000)
  await failed
})

it('a file that stops halfway is given up', async () => {
  serve()
  const failed = expect(read()).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(900)
  chunk(1)
  await vi.advanceTimersByTimeAsync(1100)
  await failed
})

it('a slow file that keeps coming arrives whole, however long it takes', async () => {
  serve()
  const file = read()
  for (const byte of [1, 2, 3, 4]) {
    await vi.advanceTimersByTimeAsync(900)
    chunk(byte)
  }
  end()
  expect([...(await file)]).toEqual([1, 2, 3, 4])
  expect(vi.getTimerCount()).toBe(0)
})
