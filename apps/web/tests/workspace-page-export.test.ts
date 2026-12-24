// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Exports of an editor mounted in the shell page (Code & Text) go through the same shell
// export as an island's (docs/spec/shell.md, Exports): `platform.files.export`, a shell
// notice, `false` on cancel, never a save or a recent file.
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
    get: vi.fn(async (): Promise<unknown> => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(
      async (_file: unknown): Promise<'file-system' | 'download' | 'picker-failed'> => 'download',
    ),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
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
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
let contexts: EditorContext[]
const docx: OfficeFile = {
  id: 'export',
  name: 'notes.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  lastModified: 1,
}

async function mounted(container = document.createElement('div')) {
  const tab = workspace.createTab('code')
  await workspace.mountInPage(tab, container, async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return contexts[0]!
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  contexts = []
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('a page editor exports through the shell export, never a save', async () => {
  const context = await mounted()
  expect(context.exportFile).toBeTypeOf('function')
  expect(await context.exportFile!(docx)).toBe(true)
  expect(f.files.export).toHaveBeenCalledExactlyOnceWith(docx)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('downloadStartedFor')
})

it('an export whose picker aborts at once is downloaded and says so', async () => {
  // the platform downloaded it because the browser's save dialog never opened
  const context = await mounted()
  f.files.export.mockResolvedValueOnce('picker-failed')
  expect(await context.exportFile!(docx)).toBe(true)
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('pickerFailedDownload')
})

it('an export tells what its format could not keep, once it is written', async () => {
  const context = await mounted()
  const file = { ...docx, notices: ['Saved without a password'] }
  expect(await context.exportFile!(file)).toBe(true)
  expect(f.notify.mock.calls).toEqual([['downloadStartedFor'], ['Saved without a password']])
})

it('a page editor export closed at the destination resolves false without a notice', async () => {
  const context = await mounted()
  f.files.export.mockRejectedValueOnce(
    new DOMException('The user aborted a request.', 'AbortError'),
  )
  expect(await context.exportFile!(docx)).toBe(false)
  expect(f.notify).not.toHaveBeenCalled()
})

it('a failed page editor export rejects with the reason', async () => {
  const context = await mounted()
  f.files.export.mockRejectedValueOnce(new Error('Disk full'))
  await expect(context.exportFile!(docx)).rejects.toThrow('Disk full')
})

it('a page editor export under a wrong extension rejects with the shell’s text', async () => {
  const context = await mounted()
  const { PlatformError } = await import('@gladoffice/platform')
  f.files.export.mockRejectedValueOnce(
    new PlatformError('Choose a filename ending in .docx.', 'wrong-extension', 'Export file', {
      params: { extension: 'docx' },
    }),
  )
  // the same text an island's export shows, in the UI language
  await expect(context.exportFile!(docx)).rejects.toThrow('errorWrongExtension')
})

it('Ctrl+P from the shell reaches an in-page editor as one print request', async () => {
  const container = document.createElement('div')
  await mounted(container)
  const seen = vi.fn()
  container.addEventListener('gladoffice-print-request', seen)
  workspace.workspace.tabs[0]!.send({ type: 'print' })
  container.removeEventListener('gladoffice-print-request', seen)
  expect(seen).toHaveBeenCalledTimes(1)
})
