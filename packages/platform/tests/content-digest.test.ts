// SPDX-License-Identifier: Apache-2.0
// A file's SHA-256 off the page (docs/spec/quality.md, Saves and opens off the page).
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { serveTimedWorker, type WorkerScope } from '../src/timed-worker'
import { digestSlices } from '../src/content-digest-job'

const MiB = 1 << 20
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const bytesOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 131) & 255)

/** What the page posted to the digest worker, and the worker itself, in this thread. */
const posted: { sizes: number[]; transfer: Transferable[] }[] = []
class DigestWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data) => setTimeout(() => this.onmessage?.({ data } as MessageEvent)),
  }
  constructor() {
    serveTimedWorker(digestSlices, this.scope)
  }
  postMessage(data: { request?: { slices: ArrayBuffer[] } }, transfer: Transferable[] = []) {
    const sizes = data.request?.slices.map((slice) => slice.byteLength)
    if (sizes) posted.push({ sizes, transfer })
    const copy = structuredClone(data, { transfer })
    setTimeout(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
  }
  terminate() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  posted.length = 0
})

it('contentDigest gives the SHA-256 of the bytes, on the page and in a worker', async () => {
  const small = bytesOf(1000)
  const large = bytesOf(2 * MiB + 5)
  // no page (a worker's own call, Node): hashed here
  const here = await import('../src/content-digest')
  expect(await here.contentDigest(small)).toBe(sha256(small))
  expect(await here.contentDigest(large)).toBe(sha256(large))
  expect(posted).toEqual([])
  vi.resetModules()
  vi.stubGlobal('document', {})
  vi.stubGlobal('Worker', DigestWorker)
  const page = await import('../src/content-digest')
  expect(await page.contentDigest(small)).toBe(sha256(small))
  expect(posted).toEqual([])
  expect(await page.contentDigest(large)).toBe(sha256(large))
  expect(posted).toHaveLength(1)
})

it('contentDigest hashes a large file here when the worker cannot load', async () => {
  class UnreachableWorker {
    onerror: ((event: ErrorEvent) => void) | null = null
    postMessage(data: object, transfer: Transferable[] = []) {
      structuredClone(data, { transfer })
      setTimeout(() => this.onerror?.(new Event('error') as ErrorEvent))
    }
    terminate() {}
  }
  vi.stubGlobal('document', {})
  vi.stubGlobal('Worker', UnreachableWorker)
  const { contentDigest } = await import('../src/content-digest')
  const bytes = bytesOf(2 * MiB + 5)
  // the first call's slices went with the worker; the next one runs inline at once
  expect(await contentDigest(bytes)).toBe(sha256(bytes))
  expect(await contentDigest(bytes)).toBe(sha256(bytes))
})

it('contentDigest moves a large file to the worker in slices', async () => {
  vi.stubGlobal('document', {})
  vi.stubGlobal('Worker', DigestWorker)
  const { contentDigest } = await import('../src/content-digest')
  const bytes = bytesOf(3 * MiB + 7)
  expect(await contentDigest(bytes)).toBe(sha256(bytes))
  const [{ sizes, transfer }] = posted as [{ sizes: number[]; transfer: ArrayBuffer[] }]
  expect(sizes).toEqual([MiB, MiB, MiB, 7])
  // moved, not cloned: the page keeps none of them, and its own bytes are untouched
  expect(transfer).toHaveLength(4)
  expect(transfer.every((slice) => slice.byteLength === 0)).toBe(true)
  expect(bytes.byteLength).toBe(3 * MiB + 7)
  expect(sha256(bytes)).toBe(sha256(bytesOf(3 * MiB + 7)))
})
