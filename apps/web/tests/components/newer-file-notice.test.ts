// SPDX-License-Identifier: Apache-2.0
// A file of a newer version (docs/spec/shell.md): the tab's panel and the read-only strip
// say so in the user's language and link to the dialog that gets the newer version.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { en } from '../../src/i18n/en'

const install = vi.hoisted(() => ({ openInstall: vi.fn(), entry: true }))
vi.mock('../../src/lib/install.svelte', () => ({
  installEntry: () => install.entry,
  appUpdatesEntry: () => false,
  openInstall: install.openInstall,
}))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: keyof typeof en, values: Record<string, string> = {}) =>
    en[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? ''),
}))

const { default: NewerFileNotice } = await import('../../src/components/NewerFileNotice.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  install.entry = true
  document.body.replaceChildren()
})

function show(opened: boolean): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(NewerFileNotice, { target, props: { name: 'Future.glad', opened } })
  flushSync()
  return target
}

it("a newer file's panel says so in the user's language and links to get the latest version", () => {
  const panel = show(false)
  expect(panel.querySelector('h2')?.textContent).toBe('Future.glad needs a newer GladOffice')
  expect(panel.textContent).toContain(
    'This file was made with a newer version of GladOffice. Update GladOffice to open it.',
  )
  const link = panel.querySelector<HTMLAnchorElement>('a[data-newer-file-get]')!
  expect(link.getAttribute('href')).toBe('#/install')
  expect(link.textContent).toBe('Get the latest GladOffice')
  link.click()
  expect(install.openInstall).toHaveBeenCalledOnce()
  // no Try again and no bug report: nothing is wrong with this version
  expect(panel.querySelector('button')).toBeNull()
})

it('a newer file opened read-only shows the strip with the same link', () => {
  const strip = show(true)
  const region = strip.querySelector('[role="region"]')!
  expect(region.getAttribute('aria-label')).toBe(en.importNewerLabel)
  expect(region.textContent).toContain(en.importNewer)
  expect(strip.querySelector('a[data-newer-file-get]')).not.toBeNull()
})

it('a host with no download or update dialog shows no link', () => {
  install.entry = false
  expect(show(false).querySelector('a')).toBeNull()
})
