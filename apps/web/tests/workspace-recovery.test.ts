// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Recovery copies and the files they belong to (docs/spec/shell.md, Recovery): a copy
// older than the saved file never comes back, and a document that was never saved
// leaves no copy behind when it is closed unchanged.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorContext,
  EditorHandle,
  OfficeFile,
  Platform,
  PlatformStorage,
  StorageMutation,
  StoreName,
} from '@gladoffice/platform'
import { equalFileContent } from '../../../packages/platform/src/storage'

const f = vi.hoisted(() => ({ platform: undefined as unknown, notify: vi.fn() }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  get platform() {
    return f.platform
  },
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
vi.mock('../src/prefetch', () => ({ prefetchEditor: vi.fn() }))

class MemoryStorage implements PlatformStorage {
  stores = new Map<StoreName, Map<string, unknown>>()
  store(name: StoreName) {
    if (!this.stores.has(name)) this.stores.set(name, new Map())
    return this.stores.get(name)!
  }
  async get<T>(store: StoreName, key: string) {
    return this.store(store).get(key) as T | undefined
  }
  async all<T>(store: StoreName) {
    return [...this.store(store).values()] as T[]
  }
  async write(mutations: StorageMutation[]) {
    for (const mutation of mutations) {
      const store = this.store(mutation.store)
      if (!mutation.delete) store.set(mutation.key, mutation.value)
      else if (
        !mutation.ifFileEquals ||
        equalFileContent(store.get(mutation.key) as OfficeFile | undefined, mutation.ifFileEquals)
      )
        store.delete(mutation.key)
    }
  }
}

const encode = (value: string) => Uint8Array.from(new TextEncoder().encode(value))
const text = (file: OfficeFile | undefined) => file && new TextDecoder().decode(file.bytes)
const officeFile = (id: string, name: string, content: string): OfficeFile => ({
  id,
  name,
  bytes: encode(content),
  mimeType: 'application/octet-stream',
  lastModified: 1,
})

let storage: MemoryStorage
let platform: Platform
let disk: string
let duringWrite: (() => void) | undefined
let workspace: typeof import('../src/lib/workspace.svelte')

/** Mount a tab whose editor serializes whatever `content()` returns. */
async function mount(
  tab: import('../src/lib/workspace.svelte').Tab,
  serialized: () => OfficeFile,
): Promise<EditorContext> {
  let context!: EditorContext
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return { save: async () => serialized(), dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return context
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  storage = new MemoryStorage()
  disk = 'v0'
  duringWrite = undefined
  const handle = {
    name: 'Report.docx',
    kind: 'file',
    getFile: async () => new File([disk], 'Report.docx'),
    createWritable: async () => ({
      write: async (bytes: Uint8Array) => {
        disk = new TextDecoder().decode(bytes)
        duringWrite?.()
      },
      close: async () => {},
    }),
  }
  const original = officeFile('report', 'Report.docx', 'v0')
  await storage.write([
    { store: 'files', key: 'report', value: { id: 'report', file: original, accessedAt: 1 } },
    { store: 'handles', key: 'report', value: { id: 'report', handle } },
  ])
  const { createPlatform } = await import('../../../packages/platform/src/platform')
  platform = createPlatform({ storage, pickers: () => ({}) })
  f.platform = platform
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(() => vi.unstubAllGlobals())

it('a successful save removes an older recovery copy so a reload opens the saved file', async () => {
  let content = 'v0'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => ({
    ...officeFile('report', 'Report.docx', content),
    // Docs stamps the save time into the file, so no two captures are equal
    lastModified: Date.now(),
  }))
  // the debounced recovery copy holds the first edit
  content = 'v1'
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(text(await platform.autosave.get('report'))).toBe('v1')
  // a second edit is saved before the next recovery copy
  content = 'v2'
  context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(disk).toBe('v2')
  expect(tab.dirty).toBe(false)
  expect(await platform.autosave.get('report')).toBeUndefined()

  // the reload restores the saved file, clean
  await platform.settings.set('shell.session', {
    tabs: [{ id: tab.id, kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: false }],
    active: tab.id,
  })
  vi.resetModules()
  workspace = await import('../src/lib/workspace.svelte')
  await workspace.restoreSession('home')
  const restored = workspace.workspace.tabs[0]!
  expect(text(restored.file)).toBe('v2')
  expect(restored.dirty).toBe(false)
  expect(f.notify).not.toHaveBeenCalledWith('recoveryAvailable', false, expect.anything())
})

it('an edit made during a save keeps a recovery copy of the newer content', async () => {
  let content = 'v1'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
  context.onDirty(true)
  // the user types again while the file is being written
  duringWrite = () => {
    content = 'v2'
    context.onDirty(true)
  }
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(disk).toBe('v1')
  expect(tab.dirty).toBe(true)
  await vi.waitFor(async () => expect(text(await platform.autosave.get('report'))).toBe('v2'))
})

it.each([
  ['an untouched new document', () => officeFile('new-doc', 'Untitled document.docx', 'blank')],
  [
    'an untouched converted copy of an opened CSV',
    () => officeFile('converted', 'People.xlsx', 'workbook'),
  ],
])('closing %s leaves no recovery copy', async (_name, serialized) => {
  const tab = workspace.createTab('sheets')
  await mount(tab, serialized)
  // the first recovery copy follows the mount
  await workspace.autosave(tab)
  const id = serialized().id
  expect(await platform.autosave.get(id)).toBeDefined()
  expect(tab.dirty).toBe(false)
  await workspace.closeTab(tab)
  expect(workspace.workspace.tabs).toEqual([])
  expect(await platform.autosave.get(id)).toBeUndefined()

  vi.resetModules()
  workspace = await import('../src/lib/workspace.svelte')
  await workspace.restoreSession('home')
  expect(f.notify).not.toHaveBeenCalledWith('recoveryAvailable', false, expect.anything())
})

it('closing a clean tab on a saved file keeps the file and its recent entry', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0'))
  await workspace.closeTab(tab)
  expect(await platform.files.get('report')).toBeDefined()
})
