// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What is unsaved is in the recovery copies before an editor runs a file's own script
// (docs/spec/quality.md, Recovery copies).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { MemoryStorage } from './platform-storage'

const f = vi.hoisted(() => ({ platform: undefined as unknown, notify: vi.fn() }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  get platform() {
    return f.platform
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { name?: string }) => (params?.name ? `${key} ${params.name}` : key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let platform: Platform
let shell: typeof import('../src/lib/workspace.svelte')

const said = () => f.notify.mock.calls.map(([message]) => (message as () => string)())
const copies = async () =>
  (await platform.autosave.list()).map(({ bytes }) => new TextDecoder().decode(bytes)).sort()

/** An open document; `save` may hold its capture back or refuse it. */
async function opened(name: string, save: (text: string) => Promise<string> = async (t) => t) {
  const tab = shell.createTab('svg')
  let context!: EditorContext
  let text = ''
  await shell.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, given: EditorContext) => {
      context = given
      given.onTitle(name)
      return {
        save: async (): Promise<OfficeFile> => ({
          id: name,
          name,
          bytes: Uint8Array.from(new TextEncoder().encode(await save(text))),
          mimeType: 'image/svg+xml',
          lastModified: 1,
        }),
        dispose: vi.fn(),
      }
    },
  }))
  return {
    keepWork: () => context.keepWork!(),
    edit(value: string) {
      text = value
      context.onDirty(true)
    },
  }
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  const { createPlatform } = await import('@gladoffice/platform/platform')
  f.platform = platform = createPlatform({ storage: new MemoryStorage(), pickers: () => ({}) })
  shell = await import('../src/lib/workspace.svelte')
  await shell.restoreSession('home')
})
afterEach(() => {
  for (const tab of shell.workspace.tabs) tab.closed = true
  shell.workspace.tabs = []
  vi.unstubAllGlobals()
})

it('keepWork answers once the unsaved work of every tab is in its recovery copy', async () => {
  const other = await opened('other.svg')
  const own = await opened('own.svg')
  other.edit('other work')
  own.edit('own work')
  expect(await copies()).toEqual([])
  expect(await own.keepWork()).toBe(true)
  expect(await copies()).toEqual(['other work', 'own work'])
  expect(said()).toEqual([])
})

it('keepWork during a copy waits for one more, with the edit made meanwhile', async () => {
  const waiting: (() => void)[] = []
  const own = await opened('own.svg', async (text) => {
    await new Promise<void>((resolve) => waiting.push(resolve))
    return text
  })
  own.edit('first')
  const first = own.keepWork()
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  own.edit('second')
  const second = own.keepWork()
  waiting[0]!()
  await vi.waitFor(() => expect(waiting).toHaveLength(2))
  waiting[1]!()
  await Promise.all([first, second])
  expect(await second).toBe(true)
  expect(await copies()).toEqual(['second'])
})

it('keepWork says no, and why, each time the work could not be kept', async () => {
  const own = await opened('own.svg')
  own.edit('work')
  vi.spyOn(platform.autosave, 'put').mockRejectedValue(new Error('no room'))
  expect(await own.keepWork()).toBe(false)
  expect(await own.keepWork()).toBe(false)
  const notice = `recoveryFailed ${shell.workspace.tabs[0]!.title}`
  expect(said()).toEqual([notice, notice])
})
