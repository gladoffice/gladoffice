// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Heavy files on use: the worker's download of a folder's files.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { download, downloadBytes, loadFile, pieceUrls } from '../src/download'

const serve = (files: Record<string, Uint8Array>) =>
  (async (url: string, init?: RequestInit) => {
    init?.signal?.throwIfAborted()
    const bytes = files[url]
    return bytes
      ? new Response(bytes as Uint8Array<ArrayBuffer>, {
          headers: { 'content-type': 'application/octet-stream' },
        })
      : new Response(null, { status: 404 })
  }) as typeof fetch

describe('heavy file download', () => {
  it('downloads a file in pieces and joins them, counting bytes', async () => {
    const fetcher = serve({
      'https://x/a.0.wasm': new Uint8Array([1, 2]),
      'https://x/a.1.wasm': new Uint8Array([3]),
    })
    let count = 0
    const bytes = await download(
      pieceUrls('https://x/', 'a.wasm', { 'a.wasm': [2, 1] }),
      (n) => (count += n),
      {
        fetcher,
      },
    )
    expect([...bytes]).toEqual([1, 2, 3])
    expect(count).toBe(3)
    expect(pieceUrls('https://x/', 'm.onnx', { 'm.onnx': [9] })).toEqual(['https://x/m.onnx'])
  })

  it('never takes the host fallback page or an error for a file', async () => {
    const page = (async () =>
      new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })) as typeof fetch
    await expect(download(['https://x/m.onnx'], () => {}, { fetcher: page })).rejects.toThrow()
    const missing = (async () => new Response(null, { status: 404 })) as typeof fetch
    await expect(download(['https://x/m.onnx'], () => {}, { fetcher: missing })).rejects.toThrow()
  })

  it('joins gzipped pieces and decompresses them, counting the bytes downloaded', async () => {
    const raw = new Uint8Array(5000).map((_, i) => i % 7)
    // each piece a gzip stream of its own (files.ts)
    const first = gzipSync(raw.subarray(0, 3000))
    const second = gzipSync(raw.subarray(3000))
    const sizes = { 'voices/a.bin.gz': [first.length, second.length] }
    const fetcher = serve({
      'https://x/voices/a.bin.0.gz': first,
      'https://x/voices/a.bin.1.gz': second,
    })
    let count = 0
    const bytes = await loadFile('https://x/', 'voices/a.bin', sizes, (n) => (count += n), {
      fetcher,
    })
    expect(bytes).toEqual(raw)
    expect(count).toBe(first.length + second.length)
    expect(downloadBytes(sizes, ['voices/a.bin'])).toBe(first.length + second.length)
  })

  it('takes a piece the host already unpacked (Content-Encoding: gzip) as it is', async () => {
    const raw = new Uint8Array(3000).map((_, i) => i % 5)
    const sizes = { 'zh/dict.txt.gz': [gzipSync(raw).length] }
    // what fetch hands over for such a response: the unpacked body, the header kept
    const fetcher = (async () =>
      new Response(raw as Uint8Array<ArrayBuffer>, {
        headers: { 'content-type': 'text/plain', 'content-encoding': 'gzip' },
      })) as typeof fetch
    const bytes = await loadFile('https://x/', 'zh/dict.txt', sizes, () => {}, { fetcher })
    expect(bytes).toEqual(raw)
  })

  it('stops on an aborted signal', async () => {
    const abort = new AbortController()
    abort.abort()
    await expect(
      download(['https://x/a'], () => {}, {
        fetcher: serve({ 'https://x/a': new Uint8Array(1) }),
        signal: abort.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
