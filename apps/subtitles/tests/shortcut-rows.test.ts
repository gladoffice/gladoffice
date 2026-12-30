// SPDX-License-Identifier: Apache-2.0
// Every row of the Keyboard shortcuts list is a key the editor handles (docs/spec/editors.md,
// Keyboard shortcuts button).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { keyEvent } from '../../../packages/ui/tests/key-event'
import { SUBTITLE_SHORTCUT_ROWS } from '../src/shortcut-rows'
import { one, open, press, setup, srt, subtitleFile, text } from './harness'

setup()

/** bound outside the editor: the search button's and the shell's */
const OUTSIDE = new Set(['searchCommands', 'regions', 'statusBar'])
const IN_TEXT = new Set(['nextCue', 'backToList'])

it('every Subtitles shortcut row is a key the editor handles', async () => {
  await open(subtitleFile(srt(9)))
  for (const row of SUBTITLE_SHORTCUT_ROWS) {
    if (OUTSIDE.has(row.id)) continue
    for (const keys of row.keys) {
      const event = keyEvent(keys)
      const at = IN_TEXT.has(row.id) ? text() : one('[data-su-table]')
      at.dispatchEvent(event)
      flushSync()
      expect(event.defaultPrevented, `${row.id} ${keys}`).toBe(true)
    }
  }
})

it('the shortcuts button and ? open the list', async () => {
  await open(subtitleFile(srt(1)))
  const dialog = () => document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
  one<HTMLButtonElement>('[data-shortcuts-button]').click()
  await vi.waitFor(() => expect(dialog()).toBeTruthy(), { timeout: 10_000 })
  const shown = [...dialog()!.querySelectorAll<HTMLElement>('[data-shortcut-row]')]
  expect(shown.map((row) => row.dataset.shortcutRow)).toEqual(
    SUBTITLE_SHORTCUT_ROWS.map((row) => row.id),
  )
  dialog()!.querySelector<HTMLButtonElement>('[data-close]')!.click()
  flushSync()
  expect(dialog()).toBeNull()
  press('?', { shiftKey: true })
  await vi.waitFor(() => expect(dialog()).toBeTruthy())
})
