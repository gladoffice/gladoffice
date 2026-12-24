// SPDX-License-Identifier: Apache-2.0
// The notation font's download that failed (docs/spec/quality.md, Bad networks).
import { expect, it, vi } from 'vitest'

const load = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('vexflow/core', async (original) => {
  const real = await original<typeof import('vexflow/core')>()
  class Font extends (real.Font as unknown as new () => object) {
    static HOST_URL = ''
    static load = load
  }
  return { ...real, Font }
})
vi.stubGlobal('FontFace', class {})

it('the notation font is asked for again after its download failed', async () => {
  const { loadNotationFont } = await import('../src/notation')
  load.mockRejectedValueOnce(new DOMException('A network error occurred.', 'NetworkError'))
  await expect(loadNotationFont()).rejects.toThrow('network')
  await loadNotationFont()
  await loadNotationFont()
  expect(load).toHaveBeenCalledTimes(2)
})
