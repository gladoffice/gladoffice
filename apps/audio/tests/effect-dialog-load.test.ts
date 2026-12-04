// SPDX-License-Identifier: Apache-2.0
// An effect's dialog loads with the first effect opened, never at the editor's opening
// (docs/spec/audio.md, Budgets): Working… while it loads, and a failed load leaves the
// editor usable with the reason in the toolbar, then loads on the next try.
import { describe, expect, it, vi } from 'vitest'
import { button, click, open, setup, sine, soundFile, ui } from './harness'

const load = vi.hoisted(() => ({
  fail: true,
  gate: undefined as Promise<void> | undefined,
}))

vi.mock('../src/EffectDialog.svelte', async (importOriginal) => {
  await load.gate
  if (load.fail) throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

setup()

const dialog = () => ui.host.querySelector('[role="dialog"]')

describe('the effect dialog loads on first use', () => {
  it('a failed load says why and leaves the editor usable; the next try opens the dialog', async () => {
    let release!: () => void
    load.gate = new Promise((resolve) => (release = resolve))
    const ctx = await open(soundFile([sine(440, 1, 0.2)]))
    click('effect.gain')
    // the dialog's code is on its way: Working…, Effects disabled, no dialog yet
    expect(ui.host.querySelector('.au-status')?.textContent).toBe('Working…')
    expect(button('effect.gain')!.disabled).toBe(true)
    expect(dialog()).toBeNull()
    release()
    // the loader's own error (Vitest's mock wraps it: its text is the browser's in the app)
    await vi.waitFor(() =>
      expect(ui.host.querySelector('[role="alert"]')?.textContent).toBeTruthy(),
    )
    expect(ui.host.querySelector('.au-status:not(.au-message)')).toBeNull()
    expect(dialog()).toBeNull()
    expect(button('effect.gain')!.disabled).toBe(false)
    expect(ctx.onDirty).not.toHaveBeenCalled()
    load.fail = false
    click('effect.gain')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(ui.host.querySelector('[role="alert"]')).toBeNull()
  })
})
