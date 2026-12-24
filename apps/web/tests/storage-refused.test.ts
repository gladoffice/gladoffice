// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A browser that gives no storage still opens, edits and saves a file, through the shell and the
// real platform (docs/spec/shell.md, Recent files, Storage refused).
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'
import { IndexedDbStorage } from '@gladoffice/platform/storage'

const shell = vi.hoisted(() => ({ platform: undefined as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  get platform() {
    return shell.platform
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askConfirm: vi.fn(),
  askConfirmAnswer: vi.fn(),
  askClose: vi.fn(),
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

const refuse = (name: string) => (): IDBFactory => {
  throw new DOMException('denied', name)
}
const REFUSALS: [string, () => IDBFactory | undefined][] = [
  ['site data blocked', refuse('SecurityError')],
  ['no indexedDB', () => undefined],
  ['a disk too full to open the database', refuse('QuotaExceededError')],
]

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal(
    '$state',
    Object.assign((v: unknown) => v, { raw: (v: unknown) => v }),
  )
})

it.each(REFUSALS)('a file opens, is edited and saved in place (%s)', async (_, factory) => {
  let disk = 'v0'
  const handle = {
    name: 'letter.txt',
    kind: 'file',
    getFile: async () => new File([disk], 'letter.txt', { type: 'text/plain' }),
    createWritable: async () => ({
      write: async (bytes: Uint8Array) => {
        disk = new TextDecoder().decode(bytes)
      },
      close: async () => {},
    }),
  }
  const { createPlatform } =
    await vi.importActual<typeof import('@gladoffice/platform')>('@gladoffice/platform')
  const platform = createPlatform({
    storage: new IndexedDbStorage('refused', factory),
    pickers: () =>
      ({ showOpenFilePicker: async () => [handle], showSaveFilePicker: vi.fn() }) as never,
  })
  shell.platform = platform
  const workspace = await import('../src/lib/workspace.svelte')

  const dropped = await platform.files.fromFile(new File(['Dear reader'], 'dropped.txt'))
  expect(await workspace.openFile(dropped)).toBeDefined()

  const [file] = await platform.files.open()
  const tab = (await workspace.openFile(file!))!
  let context: EditorContext | undefined
  await workspace.mountInPage(tab, document.createElement('div'), (async () => ({
    mountEditor: async (_host: HTMLElement, given: EditorContext) => {
      context = given
      return {
        save: async () => ({ ...file!, bytes: Uint8Array.from(new TextEncoder().encode('v1')) }),
        dispose: vi.fn(),
      }
    },
  })) as never)
  context!.onDirty(true)
  await workspace.autosave(tab)
  await workspace.saveTab(tab)
  expect(disk).toBe('v1')
})
