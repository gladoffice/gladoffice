// SPDX-License-Identifier: Apache-2.0
// A large OBJ or STL is read in a worker (docs/spec/viewers.md, 3D model).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { packModel } from '@gladoffice/scene3d-core/io/obj'
import { readForView } from '../src/read'

const OBJ = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
const STL =
  'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a\n'
const bytes = (text: string) => new TextEncoder().encode(text)
/** `text` made larger than the page reads itself, by a comment */
const large = (text: string) => bytes(`${text}# ${'x'.repeat(1 << 20)}\n`)

const workers: FakeWorker[] = []
/** answers a call as obj.worker.ts does, on this thread */
class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror = null
  terminated = false
  constructor() {
    workers.push(this)
    queueMicrotask(() => this.onmessage?.({ data: { ready: true } } as MessageEvent))
  }
  postMessage({ id, request }: { id: number; request: [Uint8Array, string] }) {
    let reply: object
    try {
      reply = { id, ok: true, value: packModel(...request).packed }
    } catch (error) {
      reply = { id, ok: false, name: 'Error', message: String(error) }
    }
    queueMicrotask(() => this.onmessage?.({ data: reply } as MessageEvent))
  }
  terminate() {
    this.terminated = true
  }
}

afterEach(() => {
  workers.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a large OBJ', () => {
  it.each([
    ['OBJ', OBJ],
    ['STL', STL],
  ])('a large %s is read in a worker, a small one on the page', async (ext, text) => {
    vi.stubGlobal('Worker', FakeWorker)
    const small = await readForView(bytes(text), `a.${ext.toLowerCase()}`)
    expect(workers).toHaveLength(0)
    const big = await readForView(large(text), `A.${ext}`)
    expect(workers).toHaveLength(1)
    expect(workers[0]!.terminated).toBe(true)
    expect(big.stats).toEqual(small.stats)
    expect(big.stats.triangles).toBe(1)
    expect(big.object.children).toHaveLength(1)
  })

  it('a large OBJ that cannot be read says so and stops its worker', async () => {
    // three.js prints the whole line, 1 MB here, which GitHub's log took 35 minutes to take in
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('Worker', FakeWorker)
    await expect(readForView(large('not a model\n').fill(65), 'bad.obj')).rejects.toThrow()
    expect(warn).toHaveBeenCalled()
    expect(workers[0]!.terminated).toBe(true)
  })

  it('without a worker a large OBJ is read on the page', async () => {
    vi.stubGlobal('Worker', undefined)
    expect((await readForView(large(OBJ), 'a.obj')).stats.triangles).toBe(1)
  })
})
