// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it, vi } from 'vitest'

// Keep transport retry tests independent of external DNS; literal SSRF gates remain real.
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]),
}))
import {
  ResponseTooLargeError,
  fetchRemoteImage,
  readBodyCapped,
  REMOTE_IMAGE_HEADERS,
} from '../src/remote-image'

const png = () => new Response('img', { status: 200 })

describe('REMOTE_IMAGE_HEADERS', () => {
  it('never adds hosted-service attribution', () => {
    expect(REMOTE_IMAGE_HEADERS.Referer).toBeUndefined()
  })

  it('always sends a browser-like User-Agent and image Accept', () => {
    expect(REMOTE_IMAGE_HEADERS['User-Agent']).toBeTruthy()
    expect(REMOTE_IMAGE_HEADERS.Accept).toContain('image/')
  })

  it('does not advertise formats the insert pipelines mislabel (avif/webp)', () => {
    expect(REMOTE_IMAGE_HEADERS.Accept).not.toContain('avif')
    expect(REMOTE_IMAGE_HEADERS.Accept).not.toContain('webp')
  })
})

describe('fetchRemoteImage', () => {
  it('returns the response on first success', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(png())
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl,
      retryDelaysMs: [0, 0],
    })
    expect(resp?.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const headers = fetchImpl.mock.calls[0]![1].headers as Record<string, string>
    expect(headers.Referer).toBeUndefined()
  })

  it('retries transient statuses until success', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('nope', { status: 503 }))
      .mockResolvedValueOnce(new Response('nope', { status: 403 }))
      .mockResolvedValueOnce(png())
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl,
      retryDelaysMs: [0, 0],
    })
    expect(resp?.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('retries network errors and returns null when the budget is exhausted', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNRESET'))
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl,
      retryDelaysMs: [0],
    })
    expect(resp).toBeNull()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('does not retry permanent statuses like 404', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('gone', { status: 404 }))
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl,
      retryDelaysMs: [0, 0],
    })
    expect(resp?.status).toBe(404)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('does not retry SSRF-blocked URLs', async () => {
    const fetchImpl = vi.fn()
    const resp = await fetchRemoteImage('https://127.0.0.1/a.png', {
      fetchImpl,
      retryDelaysMs: [0, 0],
    })
    expect(resp).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  // fetch rejects, and errors the body stream, with the signal's reason when it aborts
  const answerWhenAborted = (init: RequestInit) =>
    new Promise<never>((_, reject) =>
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
    )

  it('gives up on a server that never answers once the time limit passes', async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => answerWhenAborted(init))
    // without the limit this never settles, and the test runner's own timeout fails it
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      retryDelaysMs: [0, 0],
      timeoutMs: 50,
    })
    expect(resp).toBeNull()
    // the time limit covers the retries: an aborted download is not tried again
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('gives up on a body that stalls once the time limit passes', async () => {
    const fetchImpl = vi.fn(
      async (_url: string, init: RequestInit) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array([1, 2, 3]))
              init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason))
            },
          }),
          { status: 200 },
        ),
    )
    const resp = await fetchRemoteImage('https://example.org/a.png', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 50,
    })
    expect(resp?.ok).toBe(true)
    await expect(readBodyCapped(resp!, 1024)).rejects.toThrow()
  })
})

describe('readBodyCapped', () => {
  const chunked = (chunks: Uint8Array[], headers: Record<string, string> = {}) =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = chunks.shift()
          if (next) controller.enqueue(next)
          else controller.close()
        },
      }),
      { status: 200, headers },
    )

  it('concatenates a chunked body within the cap', async () => {
    const bytes = await readBodyCapped(chunked([new Uint8Array([1, 2]), new Uint8Array([3])]), 10)
    expect(Array.from(bytes)).toEqual([1, 2, 3])
  })

  it('rejects a Content-Length above the cap without reading the body', async () => {
    const pull = vi.fn()
    const resp = new Response(new ReadableStream({ pull }), {
      headers: { 'content-length': '11' },
    })
    await expect(readBodyCapped(resp, 10)).rejects.toBeInstanceOf(ResponseTooLargeError)
    expect(pull).not.toHaveBeenCalled()
  })

  it('stops a chunked body (no Content-Length) as soon as it passes the cap', async () => {
    let served = 0
    const resp = new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          served++
          controller.enqueue(new Uint8Array(4))
        },
      }),
    )
    await expect(readBodyCapped(resp, 10)).rejects.toBeInstanceOf(ResponseTooLargeError)
    expect(served).toBeLessThanOrEqual(4)
  })

  it('does not trust a Content-Length that undercounts the body', async () => {
    const resp = chunked([new Uint8Array(8), new Uint8Array(8)], { 'content-length': '1' })
    await expect(readBodyCapped(resp, 10)).rejects.toBeInstanceOf(ResponseTooLargeError)
  })

  it('treats a missing Content-Length as unknown rather than zero', async () => {
    const bytes = await readBodyCapped(chunked([new Uint8Array(5)]), 10)
    expect(bytes.byteLength).toBe(5)
  })
})
