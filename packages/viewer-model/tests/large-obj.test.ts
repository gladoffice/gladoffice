// SPDX-License-Identifier: Apache-2.0
// A large OBJ is read in a worker (docs/spec/viewers.md, 3D model).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { packObj, readObj } from '@gladoffice/scene3d-core/io/obj'
import { readForView } from '../src/read'

const OBJ = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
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
  postMessage({ id, request }: { id: number; request: Uint8Array }) {
    let reply: object
    try {
      reply = { id, ok: true, value: packObj(readObj(request)).packed }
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
  it('a large OBJ is read in a worker, a small one on the page', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const small = await readForView(bytes(OBJ), 'a.obj')
    expect(workers).toHaveLength(0)
    const big = await readForView(large(OBJ), 'A.OBJ')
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
