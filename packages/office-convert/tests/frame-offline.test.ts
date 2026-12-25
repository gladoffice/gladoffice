// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { frameRunner, READY_MS, ASK_AGAIN_MS } from '../src/frame'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// docs/spec/architecture.md, No 3-minute hangs
it('a converter page that cannot be reached fails the job within seconds where its frame says nothing', async () => {
  vi.useFakeTimers()
  // jsdom loads no frame's page, and says nothing of it, as Safari and Firefox of a page they cannot reach
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')))
  const job = {
    bytes: new Uint8Array([1]),
    from: 'docx' as const,
    to: 'odt' as const,
    filter: 'writer8',
  }
  const run = frameRunner().run('https://gladoffice.com/convert/writer.abc/', job, {})
  const failed = expect(run).rejects.toThrow('The converter did not start.')
  await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS + READY_MS)
  await failed
  expect(document.querySelector('iframe')).toBeNull()
})

it('one broken request never fails a converter page that loads slowly', async () => {
  vi.useFakeTimers()
  const fetched = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('network changed'))
    .mockResolvedValue(new Response())
  vi.stubGlobal('fetch', fetched)
  const job = { bytes: new Uint8Array([1]), from: 'docx', to: 'odt', filter: 'writer8' } as const
  const ended = vi.fn()
  const stop = new AbortController()
  const run = frameRunner()
    .run('https://gladoffice.com/convert/writer.abc/', job, { signal: stop.signal })
    .catch(ended)
  await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS + 2 * READY_MS)
  expect(fetched).toHaveBeenCalledTimes(2)
  expect(ended).not.toHaveBeenCalled()
  stop.abort()
  await run
})
