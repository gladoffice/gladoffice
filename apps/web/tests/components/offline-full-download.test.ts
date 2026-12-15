// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Install › full (docs/spec/shell.md, Install): "Everything here works offline" only once the
// worker's caches hold every file of the plan, not when the bytes merely arrived.
import { afterEach, expect, it, vi } from 'vitest'

const stored = new Set<string>()
vi.mock('../../src/prefetch', () => ({
  cacheOnControl: vi.fn(),
  held: vi.fn(async (href: string) => stored.has(href)),
  meteredHere: () => false,
  readToEnd: vi.fn(async () => {}),
  scheduleIdle: (run: () => void) => run(),
}))

const plan = {
  light: 10,
  files: [
    { path: 'convert/a.gz', bytes: 4 },
    { path: 'pdf/tessdata/b.gz', bytes: 6 },
  ],
}
const href = (path: string) => new URL(path, document.baseURI).href
/** files whose cache write the worker loses (a full Cache Storage) */
const lost = new Set<string>()
vi.stubGlobal(
  'fetch',
  vi.fn(async (url: URL | string) => {
    const at = String(url)
    if (at.endsWith('offline-plan.json')) return new Response(JSON.stringify(plan))
    if (!lost.has(at)) stored.add(at)
    return new Response('x')
  }),
)
Object.defineProperty(navigator, 'serviceWorker', {
  configurable: true,
  value: { controller: {}, addEventListener: vi.fn() },
})

const { chooseOfflineMode, offline } = await import('../../src/lib/offline-mode.svelte')

afterEach(() => {
  chooseOfflineMode('light')
  localStorage.clear()
  stored.clear()
  lost.clear()
})

it('the full download is done only once the caches hold every file', async () => {
  vi.useFakeTimers()
  try {
    lost.add(href('pdf/tessdata/b.gz'))
    chooseOfflineMode('full')
    await vi.runAllTimersAsync()
    await vi.waitFor(() => expect(['done', 'failed']).toContain(offline.status))
    // the bytes arrived, the write did not land: resumable, never "works offline"
    expect(offline.status).toBe('failed')
    lost.clear()
    chooseOfflineMode('full')
    await vi.runAllTimersAsync()
    await vi.waitFor(() => expect(offline.status).toBe('done'))
  } finally {
    vi.useRealTimers()
  }
})
