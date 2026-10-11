// SPDX-License-Identifier: Apache-2.0
import { downloadFile, inputFiles, mimeTypeForName, pickerTypes } from './browser'
import { IndexedDbStorage } from './storage'
import { isTextFile } from './text'
import {
  isPlatformCancellation,
  PlatformError,
  PlatformCancelledError,
  platformError,
  UnsupportedCapabilityError,
} from './errors'
import type {
  BrowserFileHandle,
  BrowserPickers,
  OfficeFile,
  OpenOptions,
  Platform,
  PlatformEvent,
  PlatformStorage,
  SaveOptions,
  SaveResult,
  StorageMutation,
  StoredFile,
  StoredHandle,
} from './types'

export interface PlatformOptions {
  storage?: PlatformStorage
  pickers?: () => BrowserPickers
  inputFiles?: (options: OpenOptions) => Promise<File[]>
  download?: (file: OfficeFile) => Promise<void>
  clipboard?: () => Pick<Clipboard, 'readText' | 'writeText'> | undefined
  confirm?: (message: string) => boolean | Promise<boolean>
  alert?: (message: string) => void | Promise<void>
  now?: () => number
  createId?: () => string
}

/** The external write completed, but local recovery/recents could not be committed. */
export class SavePersistenceError extends PlatformError {
  constructor(
    readonly result: SaveResult,
    cause: unknown,
  ) {
    const error = platformError(cause, 'Save browser copy')
    const outcome =
      result.method === 'file-system' ? 'The file was saved to disk' : 'The download was started'
    super(
      `${outcome}, but the browser copy could not be updated. Keep this tab open until you verify your file. ${error.message}`,
      error.code,
      'Save browser copy',
      { cause },
    )
    this.name = 'SavePersistenceError'
  }
}

export function copyOfficeFile(file: OfficeFile): OfficeFile {
  if (
    !file.id ||
    !file.name ||
    !(file.bytes instanceof Uint8Array) ||
    !Number.isFinite(file.lastModified)
  ) {
    throw new TypeError('A file must have an ID, name, byte buffer and finite modification time.')
  }
  return {
    id: file.id,
    name: file.name,
    bytes: new Uint8Array(file.bytes),
    mimeType: file.mimeType || mimeTypeForName(file.name),
    lastModified: file.lastModified,
  }
}

function browserId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues)
    throw new UnsupportedCapabilityError('Secure file identifiers')
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

/** No database, permissions or network request is made until a capability is invoked. */
export function createPlatform(options: PlatformOptions = {}): Platform {
  const storage = options.storage ?? new IndexedDbStorage()
  const now = options.now ?? Date.now
  const createId = options.createId ?? browserId
  const pickers =
    options.pickers ??
    (() => (typeof window === 'undefined' ? {} : (window as unknown as BrowserPickers)))
  const listeners = new Set<(event: PlatformEvent) => void>()
  const handles = new Map<string, BrowserFileHandle | null>()
  const imported = new WeakMap<File, string>()
  const saveResults = new Map<string, SaveResult>()
  const saves = new Map<string, Promise<OfficeFile>>()

  function emit(event: PlatformEvent) {
    for (const listener of listeners) {
      // A UI subscriber must not turn a completed disk write into an apparent write failure.
      try {
        listener(event)
      } catch (error) {
        console.error('GladOffice platform event listener failed', error)
      }
    }
  }

  async function visible<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (cause) {
      const error = platformError(cause, operation)
      if (!isPlatformCancellation(error)) emit({ type: 'error', error, operation })
      throw error
    }
  }

  async function readInput(file: File, id = createId()): Promise<OfficeFile> {
    return {
      id,
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type || mimeTypeForName(file.name),
      lastModified: file.lastModified,
    }
  }

  async function importFile(file: File): Promise<OfficeFile> {
    const id = imported.get(file)
    if (id) {
      const previous = await storage.get<StoredFile>('files', id)
      if (previous) return copyOfficeFile(previous.file)
    }
    const officeFile = await readInput(file)
    await storage.write([
      {
        store: 'files',
        key: officeFile.id,
        value: { id: officeFile.id, file: officeFile, accessedAt: now() } satisfies StoredFile,
      },
    ])
    imported.set(file, officeFile.id)
    return copyOfficeFile(officeFile)
  }

  async function openFiles(openOptions: OpenOptions = {}): Promise<OfficeFile[]> {
    const picker = pickers().showOpenFilePicker
    if (!picker) {
      const files = await (options.inputFiles ?? inputFiles)(openOptions)
      // Persist the whole selection atomically; one unreadable file cannot partly replace recents.
      const imports = await Promise.all(
        files.map(async (source) => ({ source, file: await readInput(source) })),
      )
      const records = imports.map((entry) => entry.file)
      await storage.write(
        records.map((file) => ({
          store: 'files',
          key: file.id,
          value: { id: file.id, file, accessedAt: now() } satisfies StoredFile,
        })),
      )
      imports.forEach(({ source, file }) => imported.set(source, file.id))
      return records.map(copyOfficeFile)
    }
    let selected: BrowserFileHandle[]
    const types = pickerTypes(openOptions.accept)
    try {
      selected = await picker.call(pickers(), {
        multiple: openOptions.multiple ?? false,
        ...(types ? { types } : {}),
      })
    } catch (error) {
      if (isPlatformCancellation(error)) return []
      throw error
    }
    return importHandles(selected)
  }

  /** Read picked or launched handles, reusing the local ID of a file seen before. */
  async function importHandles(selected: BrowserFileHandle[]): Promise<OfficeFile[]> {
    if (!selected.length) return []
    const known = await storage.all<StoredHandle>('handles')
    const selectedHandles: StoredHandle[] = []
    const records: OfficeFile[] = []
    const mutations: StorageMutation[] = []
    for (const handle of selected) {
      let id: string | undefined
      if (handle.isSameEntry) {
        for (const entry of known) {
          if (await handle.isSameEntry(entry.handle)) {
            id = entry.id
            break
          }
        }
      }
      id ??= createId()
      const file = await readInput(await handle.getFile(), id)
      records.push(file)
      selectedHandles.push({ id, handle })
      mutations.push(
        { store: 'files', key: id, value: { id, file, accessedAt: now() } satisfies StoredFile },
        { store: 'handles', key: id, value: { id, handle } satisfies StoredHandle },
      )
      // Duplicate handles returned by a picker should still use the same browser-local ID.
      if (!known.some((entry) => entry.id === id)) known.push({ id, handle })
    }
    await storage.write(mutations)
    selectedHandles.forEach(({ id, handle }) => handles.set(id, handle))
    return records.map(copyOfficeFile)
  }

  async function chooseTarget(
    name: string,
    operation: string,
    extensions?: string[],
  ): Promise<BrowserFileHandle> {
    const types = pickerTypes(extensions?.map((extension) => `.${extension}`))
    try {
      return await pickers().showSaveFilePicker!.call(pickers(), {
        suggestedName: name,
        ...(types ? { types } : {}),
      })
    } catch (error) {
      if (isPlatformCancellation(error)) throw new PlatformCancelledError(operation, error)
      throw error
    }
  }

  async function writeTarget(handle: BrowserFileHandle, bytes: Uint8Array): Promise<void> {
    if (
      handle.queryPermission &&
      (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted'
    ) {
      const permission = await handle.requestPermission?.({ mode: 'readwrite' })
      if (permission !== 'granted')
        throw new PlatformError(
          'Write permission was denied. Your document remains open. Use Save As to choose another destination.',
          'permission-denied',
          'Save file',
        )
    }
    const writer = await handle.createWritable()
    try {
      await writer.write(new Uint8Array(bytes))
      await writer.close()
    } catch (error) {
      // Aborting keeps the previous on-disk file intact when the browser supports it.
      try {
        await writer.abort?.(error)
      } catch (abortError) {
        emit({
          type: 'error',
          operation: 'Abort incomplete save',
          error: platformError(abortError, 'Abort incomplete save'),
        })
      }
      throw error
    }
  }

  /** An export (a PNG, a zip…): written where the user picks, or downloaded; never a recent file. */
  async function exportFile(file: OfficeFile): Promise<SaveResult['method']> {
    if (pickers().showSaveFilePicker) {
      await writeTarget(await chooseTarget(file.name, 'Export file'), file.bytes)
      return 'file-system'
    }
    await (options.download ?? downloadFile)(copyOfficeFile(file))
    return 'download'
  }

  async function saveFile(input: OfficeFile, saveOptions: SaveOptions): Promise<OfficeFile> {
    let handle: BrowserFileHandle | undefined
    const picker = pickers().showSaveFilePicker
    const selectTarget = () => chooseTarget(input.name, 'Save file', saveOptions.extensions)
    // A new file or Save As must open the picker before any asynchronous storage access.
    if (saveOptions.saveAs && picker) {
      handle = await selectTarget()
    } else if (!saveOptions.saveAs) {
      handle = handles.get(input.id) ?? undefined
      if (!handles.has(input.id))
        handle = (await storage.get<StoredHandle>('handles', input.id))?.handle
      if (!handle && picker) handle = await selectTarget()
    }
    const extensionOf = (name: string) =>
      name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
    const sourceExtension = extensionOf(input.name)
    const targetExtension = handle ? extensionOf(handle.name) : ''
    // Renaming encoded bytes is not a conversion: the target must carry the format's
    // extension, in every editor. Plain text may take any name; RTF stays a document.
    if (
      handle &&
      (saveOptions.extensions
        ? !saveOptions.extensions.some((extension) => extension.toLowerCase() === targetExtension)
        : sourceExtension &&
          targetExtension !== sourceExtension &&
          (sourceExtension === 'rtf' || !isTextFile(input.bytes)))
    )
      throw new PlatformError(
        saveOptions.extensions
          ? `Choose a filename ending in .${saveOptions.extensions[0]} for this file type. Changing the extension does not convert this file.`
          : 'Choose a filename with the same document extension. Changing the extension does not convert this file.',
        'unsupported',
        'Save file',
      )
    const file: OfficeFile = { ...input, name: handle?.name ?? input.name, lastModified: now() }
    let method: SaveResult['method']
    if (handle) {
      await writeTarget(handle, file.bytes)
      handles.set(file.id, handle)
      method = 'file-system'
    } else {
      await (options.download ?? downloadFile)(copyOfficeFile(file))
      method = 'download'
      // Save As without a native target must never silently reuse the previous disk file.
      if (saveOptions.saveAs) handles.set(file.id, null)
    }
    const result: SaveResult = { file: copyOfficeFile(file), method, persistedLocally: false }
    saveResults.set(file.id, result)
    const mutations: StorageMutation[] = [
      {
        store: 'files',
        key: file.id,
        value: { id: file.id, file, accessedAt: now() } satisfies StoredFile,
      },
      { store: 'autosaves', key: file.id, delete: true, ifFileEquals: input },
    ]
    if (handle)
      mutations.push({
        store: 'handles',
        key: file.id,
        value: { id: file.id, handle } satisfies StoredHandle,
      })
    else if (saveOptions.saveAs) mutations.push({ store: 'handles', key: file.id, delete: true })
    try {
      await storage.write(mutations)
      result.persistedLocally = true
    } catch (error) {
      emit({ type: 'saved', result: { ...result, file: copyOfficeFile(result.file) } })
      throw new SavePersistenceError(result, error)
    }
    emit({ type: 'saved', result: { ...result, file: copyOfficeFile(result.file) } })
    return copyOfficeFile(file)
  }

  return {
    files: {
      open: (openOptions) => visible('Open files', () => openFiles(openOptions)),
      fromFile: (file) => visible('Import file', () => importFile(file)),
      openHandles: (selected) => visible('Open files', () => importHandles(selected)),
      save(file, saveOptions = {}) {
        // Snapshot immediately, before the caller can mutate a view into engine-owned memory.
        const snapshot = copyOfficeFile(file)
        const previous = saves.get(file.id)
        const run = () => visible('Save file', () => saveFile(snapshot, saveOptions))
        const pending = previous ? previous.then(run, run) : run()
        saves.set(file.id, pending)
        const cleanup = () => {
          if (saves.get(file.id) === pending) saves.delete(file.id)
        }
        void pending.then(cleanup, cleanup)
        return pending
      },
      export: (file) => visible('Export file', () => exportFile(copyOfficeFile(file))),
      get: (id) =>
        visible('Read file', async () => {
          const entry = await storage.get<StoredFile>('files', id)
          return entry ? copyOfficeFile(entry.file) : undefined
        }),
      recent: () =>
        visible('Read recent files', async () => {
          const entries = await storage.all<StoredFile>('files')
          return entries
            .sort((a, b) => b.accessedAt - a.accessedAt)
            .map((entry) => copyOfficeFile(entry.file))
        }),
      remove: (id) =>
        visible('Remove browser copy', async () => {
          await storage.write(
            ['files', 'handles', 'autosaves'].map((store) => ({
              store: store as 'files' | 'handles' | 'autosaves',
              key: id,
              delete: true,
            })),
          )
          handles.delete(id)
          saveResults.delete(id)
        }),
      lastSaveResult(id) {
        const result = saveResults.get(id)
        return result ? { ...result, file: copyOfficeFile(result.file) } : undefined
      },
    },
    settings: {
      get: <T>(key: string, fallback: T) =>
        visible('Read setting', async () => {
          const entry = await storage.get<{ value: T }>('settings', key)
          return entry ? entry.value : fallback
        }),
      set: <T>(key: string, value: T) =>
        visible('Save setting', async () => {
          await storage.write([{ store: 'settings', key, value: { value } }])
          emit({ type: 'settings-changed', key, value })
        }),
    },
    autosave: {
      put(file) {
        const snapshot = copyOfficeFile(file)
        return visible('Autosave document', () =>
          storage.write([{ store: 'autosaves', key: snapshot.id, value: snapshot }]),
        )
      },
      get: (id) =>
        visible('Read recovery copy', async () => {
          const file = await storage.get<OfficeFile>('autosaves', id)
          return file ? copyOfficeFile(file) : undefined
        }),
      list: () =>
        visible('Read recovery copies', async () =>
          (await storage.all<OfficeFile>('autosaves'))
            .sort((a, b) => b.lastModified - a.lastModified)
            .map(copyOfficeFile),
        ),
      remove: (id) =>
        visible('Remove recovery copy', () =>
          storage.write([{ store: 'autosaves', key: id, delete: true }]),
        ),
    },
    clipboard: {
      readText: () =>
        visible('Read clipboard', async () => {
          const clipboard = options.clipboard
            ? options.clipboard()
            : globalThis.navigator?.clipboard
          if (!clipboard?.readText) throw new UnsupportedCapabilityError('Clipboard reading')
          return clipboard.readText()
        }),
      writeText: (text) =>
        visible('Write clipboard', async () => {
          const clipboard = options.clipboard
            ? options.clipboard()
            : globalThis.navigator?.clipboard
          if (!clipboard?.writeText) throw new UnsupportedCapabilityError('Clipboard writing')
          await clipboard.writeText(text)
        }),
    },
    dialogs: {
      confirm: (message) =>
        visible('Confirm', async () => {
          if (options.confirm) return options.confirm(message)
          if (typeof window === 'undefined')
            throw new UnsupportedCapabilityError('Confirmation dialog')
          return window.confirm(message)
        }),
      alert: (message) =>
        visible('Show alert', async () => {
          if (options.alert) return options.alert(message)
          if (typeof window === 'undefined') throw new UnsupportedCapabilityError('Alert dialog')
          window.alert(message)
        }),
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
