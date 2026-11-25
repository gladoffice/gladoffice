// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest'
import { XlsxWorkerClient } from '../src/index'
class FakeWorker {
  listeners = new Map<string, ((event: never) => void)[]>()
  posted: { id: number; command: string; args: unknown[]; keep?: number }[] = []
  transfers: Transferable[][] = []
  terminate = vi.fn()
  addEventListener(type: string, callback: (event: never) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback])
  }
  postMessage(
    message: { id: number; command: string; args: unknown[]; keep?: number },
    transfer: Transferable[] = [],
  ) {
    this.posted.push(message)
    this.transfers.push(transfer)
  }
  respond(data: unknown) {
    for (const listener of this.listeners.get('message') ?? []) listener({ data } as never)
  }
}
function setup() {
  const worker = new FakeWorker()
  const factory = vi.fn(() => worker as unknown as Worker)
  const onFatalError = vi.fn()
  const client = new XlsxWorkerClient({ workerFactory: factory, onFatalError })
  return { worker, factory, client, onFatalError }
}
describe('dedicated worker client', () => {
  it('does not start a worker before intent or prewarm', async () => {
    const { client, factory, worker } = setup()
    expect(factory).not.toHaveBeenCalled()
    const pending = client.prewarm()
    expect(factory).toHaveBeenCalledOnce()
    worker.respond({ id: 1, ok: true, result: undefined })
    await pending
    client.dispose()
  })
  it('correlates out-of-order replies and retains caller bytes', async () => {
    const { client, worker } = setup()
    const bytes = new Uint8Array([1, 2, 3])
    const first = client.open(bytes)
    const second = client.archiveManifest(bytes)
    worker.respond({ id: 2, ok: true, result: [] })
    worker.respond({ id: 1, ok: true, result: { sessionId: 'session' } })
    expect(await second).toEqual([])
    expect(await first).toEqual({ sessionId: 'session' })
    expect([...bytes]).toEqual([1, 2, 3])
    client.dispose()
  })
  it('an ordinary workbook error does not kill other sessions', async () => {
    const { client, worker, onFatalError } = setup()
    const pending = client.open(new Uint8Array())
    const rejection = expect(pending).rejects.toThrow('Invalid ZIP')
    worker.respond({ id: 1, ok: false, message: 'Invalid ZIP', fatal: false })
    await rejection
    expect(worker.terminate).not.toHaveBeenCalled()
    expect(onFatalError).not.toHaveBeenCalled()
    client.dispose()
  })
  it('a WASM trap invalidates all pending work and signals recovery', async () => {
    const { client, worker, onFatalError } = setup()
    const first = expect(client.prewarm()).rejects.toThrow('trap')
    const second = expect(client.archiveManifest(new Uint8Array())).rejects.toThrow('trap')
    worker.respond({ id: 1, ok: false, message: 'trap', fatal: true })
    await Promise.all([first, second])
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(onFatalError).toHaveBeenCalledOnce()
    client.dispose()
  })
  it('an archive crosses to the worker once and is named by its handle after that', async () => {
    const { client, worker } = setup()
    const bytes = new Uint8Array([1, 2, 3])
    const first = client.archiveManifest(bytes)
    const second = client.readEntries(bytes, ['a.xml'])
    const [sent, named] = worker.posted
    // a copy crosses, its buffer transferred; the caller's bytes stay whole
    const ref = sent!.args[0] as { held: number; bytes: Uint8Array }
    expect(ref.bytes).toEqual(bytes)
    expect(ref.bytes).not.toBe(bytes)
    expect(worker.transfers[0]).toEqual([ref.bytes.buffer])
    expect(named!.args[0]).toEqual({ held: ref.held })
    expect(worker.transfers[1]).toEqual([])
    worker.respond({ id: 1, ok: true, result: [] })
    worker.respond({ id: 2, ok: true, result: [] })
    await Promise.all([first, second])
    expect([...bytes]).toEqual([1, 2, 3])
    client.dispose()
  })
  it('a restarted worker is sent its archives again', async () => {
    const workers: FakeWorker[] = []
    const client = new XlsxWorkerClient({
      workerFactory: () => {
        workers.push(new FakeWorker())
        return workers.at(-1) as unknown as Worker
      },
    })
    const bytes = new Uint8Array([4])
    const lost = expect(client.archiveManifest(bytes)).rejects.toThrow('trap')
    workers[0]!.respond({ id: 1, ok: false, message: 'trap', fatal: true })
    await lost
    void client.archiveManifest(bytes).catch(() => undefined)
    expect((workers[1]!.posted[0]!.args[0] as { bytes?: Uint8Array }).bytes).toEqual(bytes)
    client.dispose()
  })
  it('an archive the worker wrote is held without crossing back', async () => {
    const { client, worker } = setup()
    const saving = client.saveArchive(new Uint8Array([1]), {})
    const keep = worker.posted[0]!.keep
    expect(keep).toEqual(expect.any(Number))
    const written = new Uint8Array([1, 9])
    worker.respond({ id: 1, ok: true, result: written })
    expect(await saving).toBe(written)
    void client.archiveManifest(written).catch(() => undefined)
    expect(worker.posted[1]!.args[0]).toEqual({ held: keep })
    client.dispose()
  })
  it("a task's progress reaches its caller", async () => {
    const { client, worker } = setup()
    const onProgress = vi.fn()
    const running = client.run('plan', [client.hold(new Uint8Array([2]))], { onProgress })
    expect(worker.posted[0]).toMatchObject({ command: 'plan', args: [{ held: 1 }] })
    worker.respond({ id: 1, progress: true })
    worker.respond({ id: 1, progress: true })
    worker.respond({ id: 1, ok: true, result: 'done' })
    expect(await running).toBe('done')
    expect(onProgress).toHaveBeenCalledTimes(2)
    client.dispose()
  })
  it('dispose rejects outstanding work and never silently restarts', async () => {
    const { client, worker } = setup()
    const pending = expect(client.prewarm()).rejects.toThrow('disposed')
    client.dispose()
    await pending
    expect(worker.terminate).toHaveBeenCalledOnce()
    await expect(client.prewarm()).rejects.toThrow('disposed')
  })
})
