// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// While a tab opens, the shell covers it with its loading screen, unless the editor shows
// its own opening progress (docs/spec/shell.md, Opening): a Docs file converting through
// the office converter shows its phase and Cancel.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({ prefetchEditor: vi.fn() }))

let workspace: typeof import('../src/lib/workspace.svelte')
const file: OfficeFile = {
  id: 'legacy',
  name: 'Legacy.rtf',
  bytes: new Uint8Array([123]),
  mimeType: 'application/rtf',
  lastModified: 1,
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
  vi.unstubAllGlobals()
})

it("an editor's own opening progress lifts the loading screen until it ends", async () => {
  const tab = workspace.createTab('docs', file)
  let context!: EditorContext
  let finish!: () => void
  const mounting = workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      ctx.onOpeningProgress?.(true)
      await new Promise<void>((resolve) => (finish = resolve))
      ctx.onOpeningProgress?.(false)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(context.onOpeningProgress).toBeTypeOf('function')
  expect(tab.mounted).toBe(false)
  expect(tab.openingProgress).toBe(true)
  finish()
  await mounting
  expect(tab.mounted).toBe(true)
  expect(tab.openingProgress).toBe(false)
})

it('an editor that loads after the 15 s limit clears its failure panel', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const tab = workspace.createTab('docs', file)
  vi.advanceTimersByTime(15_000)
  vi.useRealTimers()
  // the panel says the editor did not load, in the current language
  expect(tab.failure).toBe(true)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
  }))
  expect(tab.mounted).toBe(true)
  expect(tab.failure).toBeUndefined()
})
