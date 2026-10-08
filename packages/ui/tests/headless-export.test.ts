// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
// Modified by GladOffice: moved from electron-utils; kept only the renderer half.
import { describe, expect, it, vi } from 'vitest'

import { pollUntilReady, runHeadlessRendererExport } from '../src/headless-export'

describe('pollUntilReady', () => {
  it('returns as soon as the predicate is satisfied', async () => {
    let ticks = 0
    await pollUntilReady(() => ++ticks >= 3, 'never ready', { pollMs: 1, timeoutMs: 1000 })
    expect(ticks).toBe(3)
  })

  it('gives up with the stall message rather than hanging forever', async () => {
    await expect(
      pollUntilReady(() => false, 'no document opened', { pollMs: 1, timeoutMs: 20 }),
    ).rejects.toThrow('no document opened')
  })

  it('evaluates a lazy stall message at give-up time', async () => {
    let state = 'loading'
    const failed = pollUntilReady(
      () => false,
      () => `stuck while ${state}`,
      {
        pollMs: 5,
        timeoutMs: 30,
      },
    )
    state = 'paginating'
    await expect(failed).rejects.toThrow('stuck while paginating')
  })
})

describe('runHeadlessRendererExport', () => {
  it('reports ok when the export wrote a file', async () => {
    const exportPdf = vi.fn(() => Promise.resolve(true))
    await expect(
      runHeadlessRendererExport('/out.pdf', () => Promise.resolve(), exportPdf),
    ).resolves.toEqual({ ok: true })
    expect(exportPdf).toHaveBeenCalledWith('/out.pdf')
  })

  it('reports an error when the export produced nothing', async () => {
    await expect(
      runHeadlessRendererExport(
        '/out.pdf',
        () => Promise.resolve(),
        () => Promise.resolve(false),
      ),
    ).resolves.toEqual({ ok: false, error: 'export did not produce a file' })
  })

  it('never throws: a failed wait becomes a report', async () => {
    const exportPdf = vi.fn(() => Promise.resolve(true))
    await expect(
      runHeadlessRendererExport(
        '/out.pdf',
        () => Promise.reject(new Error('no document opened')),
        exportPdf,
      ),
    ).resolves.toEqual({ ok: false, error: 'no document opened' })
    expect(exportPdf).not.toHaveBeenCalled()
  })

  it('never throws: a failed export becomes a report', async () => {
    await expect(
      runHeadlessRendererExport(
        '/out.pdf',
        () => Promise.resolve(),
        () => Promise.reject(new Error('printToPDF failed')),
      ),
    ).resolves.toEqual({ ok: false, error: 'printToPDF failed' })
  })
})
