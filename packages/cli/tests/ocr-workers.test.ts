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

it("OCR takes three or four workers by the batch's limit, else keeps its own rule", () => {
  const on = (cores: number, freeGb: number) => {
    Object.assign(machine, { cores, freeGb })
    return ocrWorkers(true)
  }
  expect(on(64, 256)).toBe(4)
  expect(on(8, 8)).toBe(4)
  expect(on(6, 32)).toBe(3)
  expect(on(4, 32)).toBeUndefined()
  expect(on(20, 5)).toBeUndefined()
  // a Mac: its cached memory is not counted as free
  expect(on(20, 0.5)).toBeUndefined()
  Object.assign(machine, { cores: 64, freeGb: 256 })
  expect(ocrWorkers(false)).toBeUndefined()
})
