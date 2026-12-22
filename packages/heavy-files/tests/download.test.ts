// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Heavy files on use: the worker's download of a folder's files.
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { download, downloadBytes, loadFile, loadVerified, pieceUrls } from '../src/download'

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

  it('a piece whose size differs from files.json fails', async () => {
    const piece = gzipSync(new Uint8Array(3000).map((_, i) => i % 7))
    const sizes = { 'voices/a.bin.gz': [piece.length + 1] }
    const fetcher = serve({ 'https://x/voices/a.bin.gz': piece })
    const loading = loadFile('https://x/', 'voices/a.bin', sizes, () => {}, { fetcher })
    await expect(loading).rejects.toThrow('https://x/voices/a.bin.gz does not match its build')
    // a file the list does not size is taken as it comes
    const free = serve({ 'https://x/a.wasm': new Uint8Array([1, 2]) })
    expect(await loadFile('https://x/', 'a.wasm', {}, () => {}, { fetcher: free })).toEqual(
      new Uint8Array([1, 2]),
    )
  })

  it('a verified download checks each piece and keeps it in Cache Storage for the next time', async () => {
    const piece = (b: number[]) => new Uint8Array(b)
    const sha = async (bytes: Uint8Array) =>
      Buffer.from(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)).toString(
        'hex',
      )
    const list = [
      { url: 'models/ab/m.0.onnx', size: 2, sha256: await sha(piece([1, 2])) },
      { url: 'models/ab/m.1.onnx', size: 1, sha256: await sha(piece([3])) },
    ]
    const kept = new Map<string, Response>()
    const store = {
      match: async (url: string) => kept.get(url)?.clone(),
      put: async (url: string, response: Response) => void kept.set(url, response),
    }
    let fetched = 0
    const files = {
      'https://site/models/ab/m.0.onnx': piece([1, 2]),
      'https://site/models/ab/m.1.onnx': piece([3]),
    }
    const fetcher = ((url: string) => {
      fetched++
      return serve(files)(url)
    }) as typeof fetch
    let count = 0
    const bytes = await loadVerified(list, 'https://site/', store, (n) => (count += n), {
      fetcher,
    })
    expect([...bytes]).toEqual([1, 2, 3])
    expect([count, fetched, kept.size]).toEqual([3, 2, 2])
    // the next time: from the store, nothing fetched
    await loadVerified(list, 'https://site/', store, () => {}, { fetcher })
    expect(fetched).toBe(2)
    // a piece that is not the one the build named fails, and is not kept
    kept.clear()
    files['https://site/models/ab/m.1.onnx'] = piece([9])
    await expect(loadVerified(list, 'https://site/', store, () => {}, { fetcher })).rejects.toThrow(
      /does not match/,
    )
    expect(kept.has('https://site/models/ab/m.1.onnx')).toBe(false)
  })

  describe('a damaged stored piece', () => {
    const good = new Uint8Array([1, 2, 3])
    const cut = () => new Response(new Uint8Array([1, 2]))
    /** Cache Storage with one cache, `name`, holding `url` cut short, and another piece */
    const storage = (name: string, url: string) => {
      const kept = new Map([
        [url, cut()],
        ['https://x/tts/a/other.gz', cut()],
      ])
      const cache = {
        match: async (at: string) => kept.get(at)?.clone(),
        put: async (at: string, response: Response) => void kept.set(at, response),
        delete: async (at: string) => kept.delete(at),
      }
      vi.stubGlobal('caches', { keys: async () => [name], open: async () => cache })
      return { kept, cache }
    }
    afterEach(() => vi.unstubAllGlobals())

    it('is dropped from the service worker cache, so the next try downloads it again', async () => {
      const url = 'https://x/tts/a/model.onnx'
      const { kept, cache } = storage('gladoffice-tts', url)
      // the service worker answers cache first (apps/web/config/service-worker.ts)
      const fetcher = (async (at: string) =>
        (await cache.match(at)) ?? serve({ [url]: good })(at)) as typeof fetch
      const load = () =>
        loadFile('https://x/tts/a/', 'model.onnx', { 'model.onnx': [3] }, () => {}, { fetcher })
      await expect(load()).rejects.toThrow(/does not match/)
      expect([...kept.keys()]).toEqual(['https://x/tts/a/other.gz'])
      expect(await load()).toEqual(good)
    })

    it('is dropped from the models cache too', async () => {
      const url = 'https://x/models/ab/m.onnx'
      const { cache } = storage('gladoffice-models', url)
      const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', good)).toString('hex')
      const load = () =>
        loadVerified(
          [{ url: 'models/ab/m.onnx', size: 3, sha256 }],
          'https://x/',
          cache,
          () => {},
          { fetcher: serve({ [url]: good }) },
        )
      await expect(load()).rejects.toThrow(/does not match/)
      expect(await load()).toEqual(good)
    })
  })

  it('a verified download still runs when Cache Storage is full', async () => {
    const bytes = new Uint8Array([4, 5])
    const sha256 = Buffer.from(
      await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>),
    ).toString('hex')
    const full = {
      match: async () => undefined,
      put: async () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      },
    }
    const fetcher = serve({ 'https://site/models/cd/m.onnx': bytes }) as typeof fetch
    const loaded = await loadVerified(
      [{ url: 'models/cd/m.onnx', size: 2, sha256 }],
      'https://site/',
      full,
      () => {},
      { fetcher },
    )
    expect([...loaded]).toEqual([4, 5])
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
