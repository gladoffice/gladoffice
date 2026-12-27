// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'

const exposeInMainWorld = vi.fn()
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { on: vi.fn(), send: vi.fn() },
}))

it('a bad compute request rejects without waiting for a port', async () => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', new EventTarget())
  try {
    await import('./preload')
    const page = exposeInMainWorld.mock.calls[0]![1] as {
      computePort(request: unknown): Promise<void>
    }
    await expect(
      Promise.race([page.computePort(42), new Promise<void>((resolve) => setImmediate(resolve))]),
    ).rejects.toThrow('No compute port.')
  } finally {
    vi.unstubAllGlobals()
  }
})
