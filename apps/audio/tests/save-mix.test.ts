// SPDX-License-Identifier: Apache-2.0
// A Save copies the document as it is and mixes it in the save's task, after its status and
// Cancel paint (docs/spec/agent-rpc.md, One save contract; Codex r12 P2).
import { expect, it, vi } from 'vitest'
import { open, ramp, setup, soundFile, ui } from './harness'

const order = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/audio-core', async (original) => {
  const core = await original<typeof import('@gladoffice/audio-core')>()
  return {
    ...core,
    mix: (...args: Parameters<typeof core.mix>) => {
      order.push('mix')
      return core.mix(...args)
    },
  }
})
vi.mock('@gladoffice/platform/yield-to-main', async (original) => {
  const yields = await original<typeof import('@gladoffice/platform/yield-to-main')>()
  return {
    ...yields,
    nextPaint: async () => {
      order.push('paint')
    },
  }
})

setup()

it('a Save mixes the sound after its status paints, never while it is asked', async () => {
  await open(soundFile([ramp(1), ramp(1)]))
  order.length = 0
  // a chosen format is encoded (an unchanged Save gives back the opened file)
  const saving = ui.handle!.save({ format: 'flac' })
  // asked: the document is copied, nothing is mixed yet
  expect(order).not.toContain('mix')
  const file = await saving
  expect(order.indexOf('paint')).toBeGreaterThanOrEqual(0)
  expect(order.indexOf('paint')).toBeLessThan(order.indexOf('mix'))
  expect(file.name).toBe('voice.flac')
})
