// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest'
import { XlsxWorkerClient } from '../src/index'
class FakeWorker {
  listeners = new Map<string, ((event: never) => void)[]>()
  posted: { id: number; command: string; args: unknown[] }[] = []
  terminate = vi.fn()
  addEventListener(type: string, callback: (event: never) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback])
  }
  postMessage(message: { id: number; command: string; args: unknown[] }) {
    this.posted.push(message)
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
  it('dispose rejects outstanding work and never silently restarts', async () => {
    const { client, worker } = setup()
    const pending = expect(client.prewarm()).rejects.toThrow('disposed')
    client.dispose()
    await pending
    expect(worker.terminate).toHaveBeenCalledOnce()
    await expect(client.prewarm()).rejects.toThrow('disposed')
  })
})
