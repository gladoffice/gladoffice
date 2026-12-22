// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Lifecycle: an agent surface loaded with the first call.
import { describe, expect, it, vi } from 'vitest'
import type { AgentSurface, Reply } from '../src/agent'
import { lazyAgentSurface, openingWait } from '../src/lazy-agent-surface'

type Surface = AgentSurface & { dispose(): void }
const ok = <T>(value: T): Promise<Reply<T>> => Promise.resolve({ ok: true, value })

function fake(): Surface & { disposed: number } {
  const surface = {
    disposed: 0,
    inspect: vi.fn(() => ok({} as never)),
    beginRun: vi.fn(() => ok(null)),
    execute: vi.fn((_request: unknown, _options?: unknown) => ok({} as never)),
    endRun: vi.fn(() => ok(null)),
    undoRun: vi.fn(() => ok({} as never)),
    dispose() {
      surface.disposed++
    },
  }
  return surface
}

describe('lazyAgentSurface', () => {
  it('nothing loads before the first call and the surface loads once', async () => {
    const surface = fake()
    const load = vi.fn(() => Promise.resolve(surface))
    const lazy = lazyAgentSurface(load)
    expect(load).not.toHaveBeenCalled()
    expect((await lazy.inspect({})).ok).toBe(true)
    await Promise.all([
      lazy.beginRun({ runId: 'r', attachmentIds: [] }),
      lazy.endRun({ runId: 'r' }),
    ])
    expect(load).toHaveBeenCalledTimes(1)
    expect(surface.inspect).toHaveBeenCalledWith({}, undefined)
  })

  it('a failed load is tried again on the next call', async () => {
    const surface = fake()
    const load = vi
      .fn<() => Promise<Surface>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(surface)
    const lazy = lazyAgentSurface(load)
    await expect(lazy.inspect({})).rejects.toThrow('offline')
    expect((await lazy.inspect({})).ok).toBe(true)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('after dispose every call replies disposed and a late surface is disposed', async () => {
    const surface = fake()
    let resolve!: (s: Surface) => void
    const lazy = lazyAgentSurface(() => new Promise<Surface>((r) => (resolve = r)))
    const pending = lazy.inspect({})
    lazy.dispose()
    lazy.dispose()
    resolve(surface)
    expect(await pending).toMatchObject({ ok: false, code: 'disposed' })
    expect(surface.disposed).toBe(1)
    expect(surface.inspect).not.toHaveBeenCalled()
    expect(await lazy.execute({ runId: 'r', call: {} as never })).toMatchObject({
      ok: false,
      code: 'disposed',
    })
    // a surface loaded before dispose is disposed by it, once
    const early = fake()
    const used = lazyAgentSurface(() => Promise.resolve(early))
    await used.inspect({})
    used.dispose()
    used.dispose()
    expect(early.disposed).toBe(1)
    // disposing after a load that failed leaves nothing unhandled
    const failed = lazyAgentSurface(() => Promise.reject(new Error('offline')))
    await expect(failed.inspect({})).rejects.toThrow()
    failed.dispose()
  })

  it('a method the surface lacks replies unsupported', async () => {
    const lazy = lazyAgentSurface(() => Promise.resolve(fake()))
    expect(await lazy.assess!({ runId: 'r', call: {} as never })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
    expect(await lazy.verifyResponse!({ runId: 'r', text: '', executed: [] })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it('execute passes its call options through', async () => {
    const surface = fake()
    const lazy = lazyAgentSurface(() => Promise.resolve(surface))
    const options = { onProgress: () => {} }
    const request = { runId: 'r', call: {} as never }
    await lazy.execute(request, options)
    expect(surface.execute).toHaveBeenCalledWith(request, options)
  })

  it('the before hook runs beside the load on every call', async () => {
    const before = vi.fn(() => Promise.resolve())
    const lazy = lazyAgentSurface(() => Promise.resolve(fake()), before)
    await lazy.inspect({})
    await lazy.inspect({})
    expect(before).toHaveBeenCalledTimes(2)
  })

  it('ready loads the surface once and gives the loaded object', async () => {
    const surface = fake()
    const load = vi.fn(() => Promise.resolve(surface))
    const lazy = lazyAgentSurface(load)
    expect(await lazy.ready()).toBe(surface)
    await lazy.inspect({})
    expect(load).toHaveBeenCalledTimes(1)
    // after dispose it loads nothing more
    const unused = vi.fn(() => Promise.resolve(fake()))
    const closed = lazyAgentSurface(unused)
    closed.dispose()
    await expect(closed.ready()).rejects.toThrow()
    expect(unused).not.toHaveBeenCalled()
  })
})

it('openingWait ends every wait at release, or after 20 s, and waits again afterwards', async () => {
  vi.useFakeTimers()
  try {
    const opening = openingWait()
    const ended = vi.fn()
    void opening.wait().then(ended)
    void opening.wait().then(ended)
    await vi.advanceTimersByTimeAsync(19_999)
    expect(ended).not.toHaveBeenCalled()
    opening.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(ended).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    void opening.wait().then(ended)
    await vi.advanceTimersByTimeAsync(19_999)
    expect(ended).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(ended).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})
