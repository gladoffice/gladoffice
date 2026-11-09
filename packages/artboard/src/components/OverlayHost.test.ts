// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A toast's action button (docs/spec/editors.md, Check spelling and Translate slide).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import OverlayHost from './OverlayHost.svelte'
import { choiceDialog, overlays, toast } from './overlays.svelte'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  overlays.toast = null
})

it("a toast's action button runs its action and closes the toast", () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const onClick = vi.fn()
  toast('Slide translated.', { action: { label: 'Undo', onClick } })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('[role="status"] button')!
  button.click()
  flushSync()
  expect(onClick).toHaveBeenCalledTimes(1)
  expect(overlays.toast).toBeNull()
})

it('a destructive choice that is not the default shows the danger colour without a fill', () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({
    title: 'Use this template',
    choices: [
      { id: 'page', label: 'Replace the current page', primary: true },
      { id: 'design', label: 'Replace the whole design', danger: true },
    ],
  })
  flushSync()
  const button = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Replace the whole design'),
  )!
  expect(button.className).toContain('text-danger')
  expect(button.className).toContain('border-danger')
  expect(button.className).not.toContain('bg-danger-strong')
})
