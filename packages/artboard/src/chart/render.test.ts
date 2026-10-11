// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'

it('a chart renderer that failed to load is loaded again on the next use', async () => {
  vi.doMock('@gladoffice/pptx-artboard/chart', () => {
    throw new Error('offline')
  })
  const { loadChartRenderer } = await import('./render')
  await expect(loadChartRenderer()).rejects.toThrow()
  vi.doUnmock('@gladoffice/pptx-artboard/chart')
  await expect(loadChartRenderer()).resolves.toBeTypeOf('function')
}, 30_000)
