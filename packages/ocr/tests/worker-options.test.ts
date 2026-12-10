// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, Multi-core OCR: a failing page
import { expect, it, vi } from 'vitest'

const created = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: async (_langs: string[], _oem: number, options: Record<string, unknown>) => {
    created.push(options)
    return {}
  },
}))

it('a failed recognition never throws outside its own promise', async () => {
  const { createOcrWorker } = await import('../src/index')
  await createOcrWorker(['eng'], { langPath: '/x' })
  expect(created[0]!.errorHandler).toBeTypeOf('function')
  expect(() =>
    (created[0]!.errorHandler as (e: unknown) => void)(new Error('bad page')),
  ).not.toThrow()
})
