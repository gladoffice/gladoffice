// SPDX-License-Identifier: Apache-2.0
// How many OCR workers the CLI takes (docs/spec/native-compute.md, Multi-core OCR, In the CLI).
import { expect, it, vi } from 'vitest'
import { ocrWorkers } from '../src/commands/convert-pool'

const machine = vi.hoisted(() => ({ cores: 1, freeGb: 1 }))
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  availableParallelism: () => machine.cores,
  freemem: () => machine.freeGb * 2 ** 30,
}))

it("OCR takes up to four workers by the batch's limit, and its own rule inside a batch", () => {
  const on = (cores: number, freeGb: number) => {
    Object.assign(machine, { cores, freeGb })
    return ocrWorkers(true)
  }
  expect(on(64, 256)).toBe(4)
  expect(on(8, 8)).toBe(4)
  expect(on(4, 32)).toBe(2)
  expect(on(20, 5)).toBe(2)
  expect(on(2, 32)).toBe(1)
  expect(on(20, 1)).toBe(1)
  Object.assign(machine, { cores: 64, freeGb: 256 })
  expect(ocrWorkers(false)).toBeUndefined()
})
