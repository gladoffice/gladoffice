// SPDX-License-Identifier: Apache-2.0
// The .glad folder form in the app (docs/spec/shell.md, Files › Folders): a design saves into
// and opens from a folder through directory handles (Chromium) or the desktop app's folder
// commands, while the editor only ever sees the package's ZIP bytes.
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import { zipGlad, type GladEntries } from '../src/glad-container'
import { pathHandleStorage, tauriPickers } from '../src/tauri'
import { PlatformError } from '../src/errors'
import type {
  BrowserDirectoryHandle,
  OfficeFile,
  PlatformStorage,
  StorageMutation,
  StoreName,
} from '../src/types'

class MemoryStorage implements PlatformStorage {
  stores = new Map<StoreName, Map<string, unknown>>()
  constructor(private clone = false) {}
  private store(name: StoreName) {
    if (!this.stores.has(name)) this.stores.set(name, new Map())
    return this.stores.get(name)!
  }
  private copy<T>(value: T): T {
    return this.clone && value !== undefined ? structuredClone(value) : value
  }
  async get<T>(store: StoreName, key: string) {
    return this.copy(this.store(store).get(key)) as T | undefined
  }
  async all<T>(store: StoreName) {
    return [...this.store(store).values()].map((value) => this.copy(value)) as T[]
  }
  async write(mutations: StorageMutation[]) {
    for (const mutation of mutations) {
      if (mutation.delete) this.store(mutation.store).delete(mutation.key)
      else this.store(mutation.store).set(mutation.key, this.copy(mutation.value))
    }
  }
}

/** A directory handle in memory, with the File System Access methods the platform uses. */
class FakeDirectory {
  readonly kind = 'directory'
  readonly entries = new Map<string, FakeDirectory | Uint8Array>()
  permission: PermissionState = 'granted'
  requested = 0
  writes: string[] = []
  constructor(readonly name: string) {}
  async queryPermission() {
    return this.permission
  }
  async requestPermission() {
    this.requested++
    this.permission = 'granted'
    return this.permission
  }
  async isSameEntry(other: unknown) {
    return other === this
  }
  async *keys() {
    yield* this.entries.keys()
  }
  async getDirectoryHandle(name: string, options: { create?: boolean } = {}) {
    let entry = this.entries.get(name)
    if (!entry && options.create) this.entries.set(name, (entry = new FakeDirectory(name)))
    if (!(entry instanceof FakeDirectory)) throw new DOMException(name, 'NotFoundError')
    entry.writes = this.writes
    return entry
  }
  async getFileHandle(name: string, options: { create?: boolean } = {}) {
    const entry = this.entries.get(name)
    if (entry instanceof FakeDirectory || (!entry && !options.create))
      throw new DOMException(name, 'NotFoundError')
    return {
      kind: 'file',
      name,
      getFile: async () => new File([(this.entries.get(name) as Uint8Array).slice()], name),
      createWritable: async () => {
        let pending = new Uint8Array()
        return {
          write: async (bytes: Uint8Array) => void (pending = new Uint8Array(bytes)),
          close: async () => {
            this.entries.set(name, pending)
            this.writes.push(`${this.name}/${name}`)
          },
        }
      },
    }
  }
  async removeEntry(name: string) {
    this.entries.delete(name)
  }
  file(name: string): string | undefined {
    const entry = this.entries.get(name)
    return entry instanceof Uint8Array ? new TextDecoder().decode(entry) : undefined
  }
  folder(name: string): FakeDirectory {
    return this.entries.get(name) as FakeDirectory
  }
}

const encode = (text: string) => new TextEncoder().encode(text)
const MIMETYPE = 'application/vnd.gladoffice.design+zip'
const MEDIA = 'media/0123456789abcdef.png'

function packageEntries(json = '{"schema": 4}\n'): GladEntries {
  return {
    mimetype: encode(MIMETYPE),
    kind: encode('design'),
    'document.json': encode(json),
    [MEDIA]: new Uint8Array([137, 80, 78, 71]),
  }
}

function design(json?: string): OfficeFile {
  return {
    id: 'design-1',
    name: 'Poster.glad',
    bytes: zipGlad(packageEntries(json)),
    mimeType: MIMETYPE,
    lastModified: 1,
  }
}

/** a folder GladOffice wrote: the package's entries as files */
function gladFolder(name: string, entries = packageEntries()): FakeDirectory {
  const folder = new FakeDirectory(name)
  const media = new FakeDirectory('media')
  for (const [path, bytes] of Object.entries(entries))
    if (path.startsWith('media/')) media.entries.set(path.slice(6), bytes)
    else folder.entries.set(path, bytes)
  folder.entries.set('media', media)
  return folder
}

function browser(picked: FakeDirectory, storage = new MemoryStorage()) {
  const pickers = {
    showDirectoryPicker: async () => picked as unknown as BrowserDirectoryHandle,
    showSaveFilePicker: async () => {
      throw new Error('no file picker expected')
    },
  }
  let next = 0
  return createPlatform({ storage, pickers: () => pickers, createId: () => `id-${++next}` })
}

describe('the .glad folder form in the app', () => {
  it('folders are offered only where a directory picker exists', () => {
    expect(createPlatform({ pickers: () => ({}) }).files.folders?.()).toBe(false)
    const showDirectoryPicker = async () => new FakeDirectory('x') as never
    expect(createPlatform({ pickers: () => ({ showDirectoryPicker }) }).files.folders?.()).toBe(
      true,
    )
  })

  it('a folder Save As writes the package entries into <name>.glad inside the picked folder', async () => {
    const repo = new FakeDirectory('repo')
    repo.entries.set('.git', new FakeDirectory('.git'))
    repo.entries.set('README.md', encode('# repo'))
    const platform = browser(repo)
    const saved = await platform.files.save(design(), { saveAs: true, folder: true })
    expect(saved.name).toBe('Poster.glad')
    const folder = repo.folder('Poster.glad')
    expect(folder.file('mimetype')).toBe(MIMETYPE)
    expect(folder.file('kind')).toBe('design')
    expect(folder.file('document.json')).toBe('{"schema": 4}\n')
    expect(folder.folder('media').entries.has('0123456789abcdef.png')).toBe(true)
    expect(repo.file('README.md')).toBe('# repo')
    expect(await platform.files.isFolder?.(saved.id)).toBe(true)
    expect((await platform.files.recent()).map((file) => file.name)).toEqual(['Poster.glad'])
  })

  it('a folder Save As into a picked .glad folder writes into it', async () => {
    const picked = gladFolder('Poster.glad', packageEntries('{"schema": 4, "old": 1}\n'))
    const platform = browser(picked)
    await platform.files.save(design(), { saveAs: true, folder: true })
    expect(picked.file('document.json')).toBe('{"schema": 4}\n')
    expect(picked.entries.has('Poster.glad')).toBe(false)
  })

  it('a folder Save As into a folder that is not empty and not a .glad folder is refused before writing', async () => {
    const repo = new FakeDirectory('repo')
    const taken = new FakeDirectory('Poster.glad')
    taken.entries.set('notes.txt', encode('mine'))
    repo.entries.set('Poster.glad', taken)
    const platform = browser(repo)
    const error = await platform.files
      .save(design(), { saveAs: true, folder: true })
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PlatformError)
    expect((error as PlatformError).code).toBe('not-glad-folder')
    expect((error as PlatformError).params.name).toBe('Poster.glad')
    expect([...taken.entries.keys()]).toEqual(['notes.txt'])
    expect(await platform.files.recent()).toEqual([])
  })

  it('Save of a folder document writes only the changed files', async () => {
    const repo = new FakeDirectory('repo')
    const platform = browser(repo)
    const saved = await platform.files.save(design(), { saveAs: true, folder: true })
    repo.writes.length = 0
    await platform.files.save({ ...saved, bytes: design('{"schema": 4, "name": "B"}\n').bytes })
    expect(repo.writes).toEqual(['Poster.glad/document.json'])
    expect(repo.folder('Poster.glad').file('document.json')).toBe('{"schema": 4, "name": "B"}\n')
  })

  it('Save of a folder whose mimetype file is gone is refused', async () => {
    const repo = new FakeDirectory('repo')
    const platform = browser(repo)
    const saved = await platform.files.save(design(), { saveAs: true, folder: true })
    const folder = repo.folder('Poster.glad')
    folder.entries.delete('mimetype')
    const error = await platform.files.save(saved).catch((caught: unknown) => caught)
    expect((error as PlatformError).code).toBe('not-glad-folder')
    expect(folder.entries.has('mimetype')).toBe(false)
  })

  it('opening a folder hands the editor the package as ZIP bytes and records it in Recent files', async () => {
    const picked = gladFolder('Poster.glad')
    picked.entries.set('.gitattributes', encode('media/** binary\n'))
    const platform = browser(picked)
    const [opened] = await platform.files.openFolder!()
    expect(opened!.name).toBe('Poster.glad')
    expect(opened!.mimeType).toBe(MIMETYPE)
    expect(opened!.bytes).toEqual(zipGlad(packageEntries()))
    expect((await platform.files.recent()).map((file) => file.id)).toEqual([opened!.id])
    expect(await platform.files.isFolder?.(opened!.id)).toBe(true)
    // the same folder again is the same recent file
    const [again] = await platform.files.openFolder!()
    expect(again!.id).toBe(opened!.id)
  })

  it('opening a folder that is not a .glad folder is refused', async () => {
    const picked = new FakeDirectory('Holiday')
    picked.entries.set('photo.jpg', new Uint8Array([1]))
    const platform = browser(picked)
    const error = await platform.files.openFolder!().catch((caught: unknown) => caught)
    expect((error as PlatformError).code).toBe('not-glad-folder')
    expect(await platform.files.recent()).toEqual([])
  })

  it('a recent folder document asks for write permission again at its next save', async () => {
    const repo = new FakeDirectory('repo')
    const storage = new MemoryStorage()
    const saved = await browser(repo, storage).files.save(design(), { saveAs: true, folder: true })
    const folder = repo.folder('Poster.glad')
    folder.permission = 'prompt'
    // a later visit: the handle comes back from storage
    await browser(repo, storage).files.save({
      ...saved,
      bytes: design('{"schema": 4, "v": 2}\n').bytes,
    })
    expect(folder.requested).toBe(1)
    expect(folder.file('document.json')).toBe('{"schema": 4, "v": 2}\n')
  })

  it('renaming a folder document asks where at the next save', async () => {
    const repo = new FakeDirectory('repo')
    const platform = browser(repo)
    const saved = await platform.files.save(design(), { saveAs: true, folder: true })
    expect(await platform.files.rename!(saved.id, 'Flyer.glad')).toBe('save-as')
    expect(repo.entries.has('Poster.glad')).toBe(true)
  })
})

describe('the desktop folder commands', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  })

  /** a fake desktop disk: file paths to bytes; folder commands answer from it */
  function fakeDesktop(disk: Map<string, Uint8Array>, picked: string | null) {
    const calls: { command: string; args: unknown }[] = []
    const listing = (dir: string) =>
      [...disk.keys()]
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => path.slice(dir.length + 1).split('/')[0]!)
        .filter((name, index, all) => all.indexOf(name) === index)
    ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = {
      async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
        calls.push({ command, args: options?.headers ?? args })
        const { root, dir, path, name } = (options?.headers ?? args ?? {}) as Record<string, string>
        const at = (relative: string) => `${decodeURIComponent(root!)}/${relative}`
        if (command === 'pick_folder') return picked
        if (command === 'folder_child') return `${root}/${name}`
        if (command === 'folder_list') return listing(dir ? at(dir) : root!)
        if (command === 'folder_read') return disk.get(at(path!))!.slice().buffer
        if (command === 'folder_write') {
          disk.set(at(decodeURIComponent(path!)), new Uint8Array(args as Uint8Array))
          return undefined
        }
        if (command === 'folder_remove') return void disk.delete(at(path!))
        throw new Error(`unexpected ${command}`)
      },
      transformCallback: () => 1,
    }
    return calls
  }

  it('the desktop folder commands name only package entries inside the picked folder', async () => {
    const disk = new Map<string, Uint8Array>([['/home/me/repo/README.md', encode('# r')]])
    const calls = fakeDesktop(disk, '/home/me/repo')
    const storage = pathHandleStorage(new MemoryStorage(true))
    const platform = createPlatform({ pickers: () => tauriPickers, storage, abortIsClose: true })
    expect(platform.files.folders?.()).toBe(true)
    const saved = await platform.files.save(design(), { saveAs: true, folder: true })
    expect(new TextDecoder().decode(disk.get('/home/me/repo/Poster.glad/mimetype'))).toBe(MIMETYPE)
    expect(disk.has(`/home/me/repo/Poster.glad/${MEDIA}`)).toBe(true)
    expect(calls.find((call) => call.command === 'folder_child')?.args).toEqual({
      root: '/home/me/repo',
      name: 'Poster.glad',
    })
    // every write names the folder and one package entry
    const written = calls
      .filter((call) => call.command === 'folder_write')
      .map((call) => decodeURIComponent((call.args as { path: string }).path))
    expect(written.sort()).toEqual(['document.json', 'kind', MEDIA, 'mimetype'].sort())
    // the folder comes back from storage as a folder, by its path
    expect(await createPlatform({ storage }).files.isFolder?.(saved.id)).toBe(true)
    // and opening it again reads it through the same commands
    fakeDesktop(disk, '/home/me/repo/Poster.glad')
    const [opened] = await platform.files.openFolder!()
    expect(opened!.bytes).toEqual(design().bytes)
    expect(opened!.id).toBe(saved.id)
  })
})
