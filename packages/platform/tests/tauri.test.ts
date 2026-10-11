// SPDX-License-Identifier: Apache-2.0
// The desktop file bridge: native paths behave like File System Access handles,
// so opening and saving in place use the same platform code as Chromium.
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import { pathHandleStorage, tauriPickers } from '../src/tauri'
import type { PlatformStorage, StorageMutation, StoreName } from '../src/types'

class MemoryStorage implements PlatformStorage {
  stores = new Map<StoreName, Map<string, unknown>>()
  private store(name: StoreName) {
    if (!this.stores.has(name)) this.stores.set(name, new Map())
    return this.stores.get(name)!
  }
  async get<T>(store: StoreName, key: string) {
    // A structured clone: what IndexedDB would hand back.
    const value = this.store(store).get(key)
    return value === undefined ? undefined : (structuredClone(value) as T)
  }
  async all<T>(store: StoreName) {
    return [...this.store(store).values()].map((value) => structuredClone(value)) as T[]
  }
  async write(mutations: StorageMutation[]) {
    for (const mutation of mutations) {
      if (mutation.delete) this.store(mutation.store).delete(mutation.key)
      // structuredClone throws on functions, exactly like IndexedDB.
      else this.store(mutation.store).set(mutation.key, structuredClone(mutation.value))
    }
  }
}

/** A fake desktop: a dictionary of files and the dialog answers to give. */
function fakeDesktop(
  files: Record<string, string>,
  dialog: { open?: string[]; save?: string | null },
  calls: { command: string; args: unknown }[] = [],
) {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
    async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
      calls.push({ command, args })
      // Only the app's native commands record the user's choice; the plugin is not allowed.
      if (command === 'pick_open_files') return dialog.open ?? []
      if (command === 'pick_save_file') return dialog.save ?? null
      if (command === 'read_file') {
        const text = files[(args as { path: string }).path]
        if (text === undefined) throw new Error('missing')
        return new TextEncoder().encode(text).buffer
      }
      if (command === 'write_file') {
        const path = decodeURIComponent(options!.headers!.path!)
        files[path] = new TextDecoder().decode(args as Uint8Array)
        return undefined
      }
      throw new Error(`unexpected ${command}`)
    },
    transformCallback: () => 1,
  }
  return calls
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
})

describe('desktop files', () => {
  it('opens a native file and saves it back in place', async () => {
    const files = { '/home/me/notes.md': '# Hello' }
    fakeDesktop(files, { open: ['/home/me/notes.md'] })
    const platform = createPlatform({
      pickers: () => tauriPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const [opened] = await platform.files.open({ accept: ['.md'] })
    expect(opened!.name).toBe('notes.md')
    expect(new TextDecoder().decode(opened!.bytes)).toBe('# Hello')
    await platform.files.save({ ...opened!, bytes: new TextEncoder().encode('# Changed') })
    expect(files['/home/me/notes.md']).toBe('# Changed')
    expect(platform.files.lastSaveResult(opened!.id)?.method).toBe('file-system')
  })

  it('remembers the path across restarts and reuses the file ID', async () => {
    const files = { 'C:\\Docs\\report.docx': 'x' }
    fakeDesktop(files, { open: ['C:\\Docs\\report.docx'] })
    const storage = new MemoryStorage()
    const first = createPlatform({
      pickers: () => tauriPickers,
      storage: pathHandleStorage(storage),
    })
    const [opened] = await first.files.open()
    const restarted = createPlatform({
      pickers: () => tauriPickers,
      storage: pathHandleStorage(storage),
    })
    await restarted.files.save({ ...opened!, bytes: new TextEncoder().encode('y') })
    expect(files['C:\\Docs\\report.docx']).toBe('y')
    const [again] = await restarted.files.open()
    expect(again!.id).toBe(opened!.id)
  })

  it('treats a dismissed dialog as a cancellation', async () => {
    fakeDesktop({}, { open: [] })
    const platform = createPlatform({
      pickers: () => tauriPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    expect(await platform.files.open()).toEqual([])
  })

  it('desktop pickers ask the native commands, not the dialog plugin', async () => {
    const files: Record<string, string> = {}
    const calls: { command: string; args: unknown }[] = []
    fakeDesktop(files, { save: '/home/me/new.md' }, calls)
    const platform = createPlatform({
      pickers: () => tauriPickers,
      storage: pathHandleStorage(new MemoryStorage()),
    })
    await platform.files.open({ accept: ['.md'], multiple: true })
    const file = {
      id: 'n',
      name: 'new.md',
      bytes: new TextEncoder().encode('# New'),
      mimeType: 'text/markdown',
      lastModified: 0,
    }
    await platform.files.save(file, { saveAs: true })
    expect(files['/home/me/new.md']).toBe('# New')
    expect(calls.map((call) => call.command)).toEqual([
      'pick_open_files',
      'pick_save_file',
      'write_file',
    ])
    expect(calls[0]!.args).toMatchObject({ multiple: true, filters: [{ extensions: ['md'] }] })
    expect(calls[1]!.args).toMatchObject({ suggestedName: 'new.md' })
  })
})
