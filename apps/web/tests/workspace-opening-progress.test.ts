// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// While a tab opens, the shell covers it with its loading screen, unless the editor shows
// its own opening progress (docs/spec/shell.md, Opening): a Docs file converting through
// the office converter shows its phase and Cancel. An editor that mounted while its file
// still loads, and then cannot open it, gets the failure panel.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  EditorNotReadyError,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'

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
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { error?: string }) =>
    params?.error ? `${key}: ${params.error}` : key,
  currentLang: () => 'en',
}))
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

it('an editor whose file fails to open after mounting shows the failure panel and never saves', async () => {
  const tab = workspace.createTab('docs', file)
  let context!: EditorContext
  // the document is still opening: the editor declines every capture
  const save = vi.fn(async () => {
    throw new EditorNotReadyError('Docs is still opening')
  })
  const dispose = vi.fn()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return { save, dispose }
    },
  }))
  expect(tab.mounted).toBe(true)
  expect(tab.failure).toBeUndefined()
  // a recovery capture while opening is retried later, never reported
  await workspace.autosave(tab)
  expect(f.notify).not.toHaveBeenCalled()
  // a user save says "not ready" in the user's language, not the editor's text
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(f.notify).toHaveBeenCalledTimes(1)
  expect((f.notify.mock.calls[0] as unknown[])[0]).toBeTypeOf('function')
  expect(((f.notify.mock.calls[0] as unknown[])[0] as () => string)()).toBe(
    'saveFailed: editorNotReady',
  )
  expect(context.onOpenFailed).toBeTypeOf('function')
  context.onOpenFailed!('FR fichier endommagé')
  expect(tab.failure).toBe('FR fichier endommagé')
  expect(tab.mounted).toBe(false)
  // nothing marks a tab that failed to open dirty
  context.onDirty(true)
  expect(tab.dirty).toBe(false)
  save.mockClear()
  expect(await workspace.saveTab(tab)).toBe(false)
  await workspace.autosave(tab)
  expect(save).not.toHaveBeenCalled()
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.autosave.put).not.toHaveBeenCalled()
})

it('a late mounted report never clears an editor failure message', async () => {
  const tab = workspace.createTab('docs', file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      // the file fails before the host reports the mount
      ctx.onOpenFailed?.('FR fichier endommagé')
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  expect(tab.failure).toBe('FR fichier endommagé')
  expect(tab.mounted).toBe(false)
})
