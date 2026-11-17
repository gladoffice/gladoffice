// SPDX-License-Identifier: Apache-2.0
// About in the desktop app (docs/spec/desktop.md, Updates and storage): its entry is a link to
// the Install address that opens Updates and storage in place and closes About.
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

const f = vi.hoisted(() => ({ openInstall: vi.fn() }))
vi.mock('../../src/lib/install.svelte', () => ({
  install: { installed: false },
  installEntry: () => false,
  appUpdatesEntry: () => true,
  openInstall: f.openInstall,
}))
vi.mock('../../src/lib/offline-files', () => ({
  offlineFilesSize: async () => 0,
  removeOfflineFiles: async () => {},
}))

import AboutDialog from '../../src/components/AboutDialog.svelte'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

it('About’s Updates and storage link opens the app’s Updates and storage and closes About', () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
        this.dispatchEvent(new Event('close'))
      },
    },
  })
  component = mount(AboutDialog, { target: document.body, props: { open: true } })
  flushSync()
  const link = document.getElementById('about-app-updates') as HTMLAnchorElement
  expect(document.getElementById('about-install')).toBeNull()
  expect(link.getAttribute('href')).toBe('#/install')
  fireEvent.click(link)
  expect(f.openInstall).toHaveBeenCalledTimes(1)
  expect((document.getElementById('about-dialog') as HTMLDialogElement).open).toBe(false)
})
