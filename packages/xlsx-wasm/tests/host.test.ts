// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { serveEngine, type EngineScope } from '../src/host'
import type { WorkerRequest, WorkerResponse } from '../src/protocol'

/** A scope whose replies are recorded with what they transfer. */
function scope() {
  let listener: ((event: { data: WorkerRequest }) => void) | undefined
  const replies: { message: WorkerResponse; transfer: Transferable[] }[] = []
  const target: EngineScope = {
    addEventListener: (_type, fn) => {
      listener = fn
    },
    postMessage: (message, transfer) => replies.push({ message, transfer }),
    close: vi.fn(),
  }
  /** Posts a request; a release has no reply. */
  const post = (request: WorkerRequest) => listener!({ data: request })
  const send = async (request: WorkerRequest) => {
    const before = replies.length
    post(request)
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(before))
    return replies.at(-1)!
  }
  return { target, post, send, replies }
}

const engine = {
  archive_manifest: (bytes: Uint8Array) => [{ name: 'size', uncompressedSize: bytes.length }],
  save_archive: (bytes: Uint8Array) => new Uint8Array([...bytes, 9]),
}

describe('the engine host', () => {
  it('the engine host resolves held archives and keeps written ones', async () => {
    const { target, send } = scope()
    serveEngine(target, async () => engine)
    const first = await send({
      id: 1,
      command: 'archiveManifest',
      args: [{ held: 1, bytes: new Uint8Array([1, 2]) }],
    })
    expect(first.message).toMatchObject({ ok: true, result: [{ uncompressedSize: 2 }] })
    // named by its handle alone
    const again = await send({ id: 2, command: 'archiveManifest', args: [{ held: 1 }] })
    expect(again.message).toMatchObject({ ok: true, result: [{ uncompressedSize: 2 }] })
    // the written archive is held as 2 and its buffer still crosses back
    const saved = await send({ id: 3, command: 'saveArchive', args: [{ held: 1 }, {}], keep: 2 })
    expect(saved.message).toMatchObject({ ok: true, result: new Uint8Array([1, 2, 9]) })
    expect(saved.transfer).toHaveLength(1)
    const kept = await send({ id: 4, command: 'archiveManifest', args: [{ held: 2 }] })
    expect(kept.message).toMatchObject({ ok: true, result: [{ uncompressedSize: 3 }] })
  })

  it('a released archive is dropped', async () => {
    const { target, post, send } = scope()
    serveEngine(target, async () => engine)
    await send({ id: 1, command: 'archiveManifest', args: [{ held: 7, bytes: new Uint8Array(4) }] })
    post({ id: 0, command: 'release', args: [7] })
    const missing = await send({ id: 3, command: 'archiveManifest', args: [{ held: 7 }] })
    expect(missing.message).toMatchObject({ ok: false, fatal: false })
  })

  it("a held archive's buffer is never transferred away", async () => {
    const { target, send } = scope()
    const bytes = new Uint8Array([5, 6])
    serveEngine(target, async () => engine, {
      same: (_context, held: Uint8Array) => held,
    })
    const reply = await send({ id: 1, command: 'same', args: [{ held: 1, bytes }] })
    expect(reply.message).toMatchObject({ ok: true, result: bytes })
    expect(reply.transfer).toEqual([])
  })

  it("a task's progress reaches its caller before its result", async () => {
    const { target, send, replies } = scope()
    serveEngine(target, async () => engine, {
      steps: (context) => {
        context.progress()
        context.progress()
        return context.call('archiveManifest', new Uint8Array(3))
      },
    })
    await send({ id: 1, command: 'steps', args: [] })
    await vi.waitFor(() => expect(replies).toHaveLength(3))
    expect(replies.map((reply) => reply.message)).toEqual([
      { id: 1, progress: true },
      { id: 1, progress: true },
      { id: 1, ok: true, result: [{ name: 'size', uncompressedSize: 3 }] },
    ])
  })
})
