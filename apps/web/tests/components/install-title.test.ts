// SPDX-License-Identifier: Apache-2.0
// The Install dialog's title carries the build's version (docs/spec/shell.md, Version).
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

vi.mock('../../src/brand', async (original) => ({
  ...(await original<typeof import('../../src/brand')>()),
  version: '1.0.0-alpha.1 (8c36c41c7c)',
}))
// the shell's theme and narrow-window code read media queries when they load
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { default: InstallDialog } = await import('../../src/components/InstallDialog.svelte')
const { install } = await import('../../src/lib/install.svelte')

let component: ReturnType<typeof mount> | undefined
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  install.open = false
  document.body.replaceChildren()
})

it("the Install dialog's title shows the version after its name", async () => {
  install.open = true
  component = mount(InstallDialog, { target: document.body })
  await tick()
  flushSync()
  const dialog = document.querySelector('#install-dialog')!
  // the dialog is named by its name alone
  expect(dialog.getAttribute('aria-labelledby')).toBe('install-title')
  expect(document.getElementById('install-title')?.textContent).toBe('Download & storage')
  const version = document.getElementById('install-version')!
  expect(version.closest('h2')).toBe(document.getElementById('install-title')!.closest('h2'))
  expect(version.textContent).toBe('Version 1.0.0-alpha.1 (8c36c41c7c)Alpha')
  // the version reads left to right inside Arabic and Hebrew text
  expect(version.querySelector('bdi')?.getAttribute('dir')).toBe('ltr')
  expect(version.querySelector('bdi')?.textContent).toBe('1.0.0-alpha.1 (8c36c41c7c)')
  expect(document.getElementById('install-release')?.textContent).toBe('Alpha')
})
