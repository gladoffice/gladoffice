// SPDX-License-Identifier: Apache-2.0
// The headless export's watch (docs/spec/conversions.md, Headless exports): only the
// no-progress window stops an export, never a slow answer to the progress question.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runPageExport } from '../src/formats/headless-export'
import type { DiagramBrowser } from '../src/formats/diagrams'

afterEach(() => {
  vi.useRealTimers()
})

/** a page whose export ends at `endMs` and whose progress answers take `answerMs` */
function page(endMs: number, answerMs: number) {
  let frame = 0
  const later = <T>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms))
  return {
    evaluate: (expr: string) =>
      expr === 'gladofficeExportProgress()'
        ? later(answerMs, { done: ++frame, total: 100 })
        : later(endMs, { ok: true }),
    // as DiagramBrowser.limit: no answer within `ms` is an error
    limit: <T>(work: Promise<T>, ms = 15_000) =>
      Promise.race([
        work,
        new Promise<never>((_, no) =>
          setTimeout(() => no(new Error('the browser did not answer')), ms),
        ),
      ]),
  } as unknown as DiagramBrowser
}

describe('headless export watch', () => {
  it('a page answering after more than 10 s still completes', async () => {
    vi.useFakeTimers()
    const run = runPageExport<{ ok: boolean; bytes?: number }>(
      page(60_000, 15_000),
      'gladofficeExportMp4()',
    )
    await vi.advanceTimersByTimeAsync(61_000)
    await expect(run).resolves.toMatchObject({ made: { ok: true } })
  })

  it('an export without progress for the stall window fails', async () => {
    vi.useFakeTimers()
    const run = runPageExport(page(10_000_000, 10_000_000), 'gladofficeExportMp4()', {
      stallMs: 30_000,
    })
    const failed = expect(run).rejects.toThrow('made no progress for 30 s')
    await vi.advanceTimersByTimeAsync(40_000)
    await failed
  })
})
