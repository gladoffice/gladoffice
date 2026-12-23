// SPDX-License-Identifier: Apache-2.0
import type { AgentSurface, Reply } from './agent'

type Method = keyof AgentSurface
type Disposable = AgentSurface & { dispose(): void }

const METHODS = [
  'inspect',
  'beginRun',
  'execute',
  'endRun',
  'undoRun',
  'verifyResponse',
  'assess',
  'listen',
] as const satisfies readonly Method[]

/**
 * For an editor that hands over its surface before its document is open (docs/spec/agent-editors.md,
 * A document still opening): `wait` ends at the next `release`, or after 20 s, before the
 * shell gives up on an unanswered call at 30 (agent-rpc.ts).
 */
export function openingWait(): { wait(): Promise<void>; release(): void } {
  const waiting = new Set<() => void>()
  return {
    wait: () =>
      new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          waiting.delete(done)
          resolve()
        }
        const timer = setTimeout(done, 20_000)
        waiting.add(done)
      }),
    release: () => waiting.forEach((done) => done()),
  }
}

/**
 * An editor's agent surface, loaded with the first agent call (docs/spec/agent-editors.md,
 * Lifecycle), so its tools, op catalogue and guide stay out of the editor's first open. `load` is the
 * editor's own `import('./surface')`, so the chunk split stays in the editor's package.
 * A failed load is tried again on the next call; after `dispose` every call replies
 * `disposed`, and a surface that finishes loading after it is disposed at once. `before`
 * runs beside the load on every call (Design's video ops).
 */
export function lazyAgentSurface<T extends Disposable>(
  load: () => Promise<T>,
  before?: () => Promise<unknown> | undefined,
): Disposable & { ready(): Promise<T> } {
  let disposed = false
  let loading: Promise<T> | undefined
  let loaded: T | undefined
  const closed = { ok: false, code: 'disposed', message: 'The editor was closed.' } as const
  const surface = () =>
    (loading ??= load().then(
      (made) => {
        // a surface that lands after dispose is disposed here, once
        if (disposed) made.dispose()
        else loaded = made
        return made
      },
      (error: unknown) => {
        // a failed load (offline, a new deploy) is tried again on the next use
        loading = undefined
        throw error
      },
    ))
  const call =
    (method: Method) =>
    async (request: unknown, options?: unknown): Promise<Reply<never>> => {
      if (disposed) return closed
      const [made] = await Promise.all([surface(), before?.()])
      if (disposed) return closed
      const run = made[method] as
        ((request: unknown, options?: unknown) => Promise<Reply<never>>) | undefined
      if (!run) return { ok: false, code: 'unsupported', message: `${method} is not supported.` }
      // `execute` takes the call options (its progress reports)
      return run.call(made, request, options)
    }
  const lazy = Object.fromEntries(
    METHODS.map((method) => [method, call(method)]),
  ) as Required<AgentSurface>
  return {
    ...lazy,
    // for an editor's own calls beyond AgentSurface (Docs' selection capture and queue)
    ready: () => (disposed ? Promise.reject(new Error('disposed')) : surface()),
    dispose() {
      if (disposed) return
      disposed = true
      loaded?.dispose()
    },
  }
}
