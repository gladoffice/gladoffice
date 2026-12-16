// SPDX-License-Identifier: Apache-2.0
// While an effect's dialog loads, Working… stays and Effects stay disabled (docs/spec/audio.md,
// Budgets), even when Play's mix, which says Working… too, ends first. A file of its own: the
// dialog's module loads once per file.
import { expect, it, vi } from 'vitest'
import { button, click, open, setup, sine, soundFile, ui } from './harness'

const load = vi.hoisted(() => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
})

vi.mock('../src/EffectDialog.svelte', async (importOriginal) => {
  await load.gate
  return importOriginal()
})

setup()

it("Play's mix while the dialog loads leaves Working… and Effects disabled until it is there", async () => {
  await open(soundFile([sine(440, 1, 0.2)]))
  // two tracks: Play mixes them first, with Working… of its own
  click('toolbar.addTrack')
  click('effect.gain')
  click('transport.play')
  await vi.waitFor(() => expect(ui.ctx.onPlaying).toHaveBeenLastCalledWith(true, expect.anything()))
  expect(ui.host.querySelector('.au-status')?.textContent).toBe('Working…')
  expect(button('effect.gain')!.disabled).toBe(true)
  load.release()
  await vi.waitFor(() => expect(ui.host.querySelector('[role="dialog"]')).not.toBeNull())
  expect(ui.host.querySelector('.au-status')).toBeNull()
})
