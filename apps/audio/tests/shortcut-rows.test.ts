// SPDX-License-Identifier: Apache-2.0
// The Audio editor's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button):
// its button is the last control before Zoom out, `?` opens it too, and every row is a key the
// editor handles.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { keyEvent } from '../../../packages/ui/tests/key-event'
import { AUDIO_SHORTCUT_ROWS } from '../src/shortcut-rows'
import { open, press, ramp, setup, soundFile, ui } from './harness'

setup()

/** the shell's keys, bound outside the editor (command-search.md, Keys; accessibility.md, No trap) */
const SHELL = new Set(['searchCommands', 'regions'])

const dialog = () => document.querySelector<HTMLElement>('[data-shortcuts-dialog]')

describe('Audio Keyboard shortcuts list', () => {
  it('every Audio shortcut row is a key the editor handles', async () => {
    await open(soundFile([ramp(2)]))
    const editor = ui.host.querySelector<HTMLElement>('.au-editor')!
    for (const row of AUDIO_SHORTCUT_ROWS) {
      if (SHELL.has(row.id)) continue
      for (const keys of row.keys) {
        // a selection, so Esc has one to leave
        press('a', { ctrlKey: true })
        const event = keyEvent(keys)
        editor.dispatchEvent(event)
        flushSync()
        expect(event.defaultPrevented, `${row.id} ${keys}`).toBe(true)
        // Space started playing: stop it again
        if (row.id === 'playPause') press(' ')
      }
    }
  })

  it('the shortcuts button is the last control before Zoom out and opens the list', async () => {
    await open(soundFile([ramp(2)]))
    const button = ui.host.querySelector<HTMLButtonElement>('[data-shortcuts-button]')!
    expect(button.nextElementSibling?.getAttribute('data-command')).toBe('toolbar.zoomOut')
    expect(button.title).toBe('Keyboard shortcuts (?)')
    button.click()
    await vi.waitFor(() => expect(dialog()).toBeTruthy(), { timeout: 10000 })
    const rows = [...dialog()!.querySelectorAll<HTMLElement>('[data-shortcut-row]')]
    expect(rows.map((row) => row.dataset.shortcutRow)).toEqual(AUDIO_SHORTCUT_ROWS.map((r) => r.id))
    expect(dialog()!.querySelector('[data-shortcut-row="extend"]')!.textContent).toContain(
      'Shift+←',
    )
    dialog()!.querySelector<HTMLButtonElement>('[data-close]')!.click()
    flushSync()
    expect(dialog()).toBeNull()
    // `?` on the editor opens it as well
    expect(press('?', { shiftKey: true }).defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(dialog()).toBeTruthy())
  })
})
