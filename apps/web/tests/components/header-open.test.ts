// SPDX-License-Identifier: Apache-2.0
// The top bar's Open button while Home's heading is hidden (docs/spec/shell.md, Header,
// Settings › Home).
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      remove: async () => {},
      get: async () => {},
      list: async () => [],
    },
    files: { recent: async () => [], get: async () => undefined },
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => (key === 'openOrDropFile' ? 'Open or drop a file' : key),
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({ prefetchEditor: vi.fn(), downloadEditor: vi.fn() }))
const openFiles = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/workspace.svelte', async (original) => ({
  ...(await original<object>()),
  openFiles,
}))

const { default: Header } = await import('../../src/components/Header.svelte')
const { setSetting } = await import('../../src/settings/store')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  setSetting('homeHeading', true)
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

it("hiding the Home heading shows the top bar's Open button, which opens the file picker", () => {
  component = mount(Header, { target: document.body, props: { onAiSettings() {} } })
  flushSync()
  expect(document.getElementById('bar-open-button')).toBeNull()
  setSetting('homeHeading', false)
  flushSync()
  const open = document.getElementById('bar-open-button')!
  // right after the tabs
  expect(open.previousElementSibling?.classList.contains('tab-strip')).toBe(true)
  expect(open.title).toMatch(/^Open or drop a file \((Ctrl\+O|⌘O)\)$/)
  expect(open.getAttribute('aria-label')).toBe(open.title)
  expect(open.hasAttribute('data-opens-document')).toBe(true)
  fireEvent.click(open)
  expect(openFiles).toHaveBeenCalledTimes(1)
  setSetting('homeHeading', true)
  flushSync()
  expect(document.getElementById('bar-open-button')).toBeNull()
})
