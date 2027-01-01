// SPDX-License-Identifier: Apache-2.0
// Saving shows on the tab (docs/spec/shell.md, Tabs › Saving shows on the tab): while a
// save runs, a busy ring sits where the unsaved dot does and the tab is aria-busy; the
// ring is in the page before the editor is asked for its content.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  files: {
    save: vi.fn(async (file: unknown) => file),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  askSaveFormat: vi.fn(),
}))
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
    files: f.files,
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/dialogs.svelte', () => ({ askSaveFormat: f.askSaveFormat }))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {}, SETTINGS_ROUTE: '#/settings' }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const workspace = await import('../../src/lib/workspace.svelte')
const { default: Header } = await import('../../src/components/Header.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}

it('a saving tab shows a busy mark in place of the unsaved dot and aria-busy', async () => {
  const seen: { busy: string | null; ring: boolean; dot: boolean }[] = []
  let finish!: (file: EditorCapture) => void
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (
      _container: HTMLElement,
      _context: EditorContext,
    ): Promise<EditorHandle> => ({
      // the heavy work: what the tab shows the moment it starts
      save: () => {
        const button = document.getElementById(`tab-${tab.id}`)!
        seen.push({
          busy: button.getAttribute('aria-busy'),
          ring: !!button.querySelector('.tab-saving'),
          dot: !!button.querySelector('.dirty-dot'),
        })
        return new Promise((resolve) => (finish = resolve))
      },
      dispose: vi.fn(),
    }),
  }))
  expect(tab.mounted).toBe(true)
  tab.dirty = true
  component = mount(Header, { target: document.body })
  flushSync()
  const button = () => document.getElementById(`tab-${tab.id}`)!
  expect(button().getAttribute('aria-busy')).toBe('false')
  expect(button().querySelector('.dirty-dot')).not.toBeNull()
  expect(button().querySelector('.tab-saving')).toBeNull()

  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(seen).toHaveLength(1))
  expect(seen[0]).toEqual({ busy: 'true', ring: true, dot: false })
  expect(button().querySelector('.tab-saving')?.getAttribute('aria-label')).toBe('statusSaving')

  finish({ ...source })
  expect(await saving).toBe(true)
  flushSync()
  expect(button().getAttribute('aria-busy')).toBe('false')
  expect(button().querySelector('.tab-saving')).toBeNull()
  expect(button().querySelector('.dirty-dot')).not.toBeNull()
})

// docs/spec/shell.md, UI consistency, Right to left: "2026.docx" among Arabic words
it('a tab’s file name keeps its own direction', () => {
  workspace.createTab('docs', { ...source, name: '2026.docx' })
  component = mount(Header, { target: document.body })
  flushSync()
  expect(document.querySelector('.tab-title > bdi')?.textContent).toBe('2026.docx')
})

it('the tab shows no busy ring while the save type or the file picker is open', async () => {
  const formats = [
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { id: 'md', extensions: ['md'], mimeType: 'text/markdown' },
  ]
  const tab = workspace.createTab('docs', source)
  const ring = () => {
    flushSync()
    const button = document.getElementById(`tab-${tab.id}`)!
    return { busy: button.getAttribute('aria-busy'), ring: !!button.querySelector('.tab-saving') }
  }
  const seen: Record<string, ReturnType<typeof ring>> = {}
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => {
        seen.capture = ring()
        return { ...source }
      },
      saveFormats: () => formats,
      dispose: vi.fn(),
    }),
  }))
  component = mount(Header, { target: document.body })
  let chooseType!: (format: (typeof formats)[number]) => void
  f.askSaveFormat.mockImplementationOnce(() => {
    seen.type = ring()
    return new Promise((resolve) => (chooseType = resolve))
  })
  let pick!: () => void
  f.files.save.mockImplementationOnce(
    async (file: unknown, options?: { onPick?(): void; onWrite?(): void }) => {
      // the platform opens its picker, then writes where the user chose
      options?.onPick?.()
      seen.picker = ring()
      await new Promise<void>((resolve) => (pick = resolve))
      options?.onWrite?.()
      seen.write = ring()
      return file
    },
  )
  const saving = workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(seen.type).toBeDefined())
  expect(ring()).toEqual({ busy: 'false', ring: false })
  chooseType(formats[0]!)
  await vi.waitFor(() => expect(seen.picker).toBeDefined())
  expect(ring()).toEqual({ busy: 'false', ring: false })
  pick()
  expect(await saving).toBe(true)
  expect(seen).toEqual({
    type: { busy: 'false', ring: false },
    capture: { busy: 'true', ring: true },
    picker: { busy: 'false', ring: false },
    write: { busy: 'true', ring: true },
  })
  expect(ring()).toEqual({ busy: 'false', ring: false })
})
