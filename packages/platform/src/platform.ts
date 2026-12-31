// SPDX-License-Identifier: Apache-2.0
import { browserId, downloadFile, inputFiles, mimeTypeForName, pickerTypes } from './browser'
import {
  awayMutations,
  forgetMutations,
  keepMutations,
  recentFiles,
  renameAway,
} from './recent-files'
import { equalFileContent, IndexedDbStorage, PART } from './storage'
import { sameBytes } from './same-bytes'
import { checkExtension, ownExtensions, requiredExtensions } from './save-extension'
import { documentHandles, projectFolder } from './project-folder'
import { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'
import type { PackageDirectory } from './package-folder'
import { answered, answeredBytes } from './slow-drive'
import type { RangeReader } from './write-guard'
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
  ConfirmLabels,
  GitFolderHost,
  OfficeFile,
  PlatformApp,
  PlatformKeychain,
  OpenOptions,
  Platform,
  PlatformStorage,
  RecentFile,
  RenameOutcome,
  SaveOptions,
  SaveQuestions,
  ExportMethod,
  SaveResult,
  StorageMutation,
  StoredFile,
  StoredHandle,
} from './types'

/**
 * A save picker that rejects as closed sooner than this after opening was never shown
 * (docs/spec/shell.md, Saving): no one reads and closes a save dialog in half a second.
 */
const PICKER_FAILED_MS = 500
export interface PlatformOptions {
  storage?: PlatformStorage
  pickers?: () => BrowserPickers
  /** The desktop app: a dropped File's own file on disk, which it then saves in place. */
  handleOf?: (file: File) => BrowserFileHandle | undefined
  inputFiles?: (options: OpenOptions) => Promise<File[]>
  download?: (file: OfficeFile) => Promise<void>
  confirm?: (message: string, labels?: ConfirmLabels) => boolean | Promise<boolean>
  alert?: (message: string, title?: string) => void | Promise<void>
  now?: () => number
  createId?: () => string
  /** The desktop app's keychain (`Platform.keychain`). */
  keychain?: PlatformKeychain
  /** The desktop app's own `fetch` (`Platform.network`). */
  fetch?: typeof fetch
  /** Which GladOffice app hosts the page (`Platform.app`). */
  app?: PlatformApp
  /**
   * The pickers' AbortError always means the user closed them (the app's own dialogs), never
   * a browser picker that failed to open (docs/spec/shell.md, Saving).
   */
  abortIsClose?: boolean
  /** The desktop app's git folders (`Platform.gitFolder`; docs/spec/git-folder.md). */
  gitFolder?: GitFolderHost
}

/** The external write completed, but local recovery/recents could not be committed. */
export class SavePersistenceError extends PlatformError {
  readonly result: SaveResult
  constructor(result: SaveResult, cause: unknown) {
    const error = platformError(cause, 'Save browser copy')
    const outcome =
      result.method === 'file-system' ? 'The file was saved to disk' : 'The download was started'
    super(
      `${outcome}, but the browser copy could not be updated. Keep this tab open until you verify your file. ${error.message}`,
      error.code,
      'Save browser copy',
      { cause, params: error.params },
    )
    this.name = 'SavePersistenceError'
    this.result = result
  }
}

/** What a stored tab's or recovery copy's next Save asks. */
export const questionsOf = (kept: SaveQuestions): SaveQuestions => ({
  ...(kept.saveAsFirst === true || kept.saveAsFirst === 'opened'
    ? { saveAsFirst: kept.saveAsFirst }
    : {}),
  ...(kept.signedInside === true ? { signedInside: true } : {}),
  ...(kept.restoredFrom !== undefined ? { restoredFrom: kept.restoredFrom } : {}),
  ...(kept.unrecorded !== undefined ? { unrecorded: kept.unrecorded } : {}),
})

/** A snapshot: later changes to the file's own bytes do not reach it. */
export const copyOfficeFile = (file: OfficeFile): OfficeFile =>
  officeFile(file, (bytes) => new Uint8Array(bytes))

/** The same to store or save; large bytes stay the caller's, who leaves them unchanged (`PART`). */
const heldFile = (file: OfficeFile): OfficeFile =>
  file.bytes?.length > PART ? officeFile(file) : copyOfficeFile(file)

/**
 * The file's known fields, checked, with its bytes as they are. For bytes nothing else holds
 * (just read from disk, or IndexedDB's own clone): a copy of a large sound holds the page for
 * 0.4 s.
 */
function officeFile(file: OfficeFile, own = (bytes: Uint8Array) => bytes): OfficeFile {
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
    bytes: own(file.bytes),
    mimeType: file.mimeType || mimeTypeForName(file.name),
    lastModified: file.lastModified,
    ...(file.form === 'folder' ? { form: 'folder' as const } : {}),
    ...(file.asNew === true ? { asNew: true as const } : {}),
    ...(file.keepsTags === true ? { keepsTags: true as const } : {}),
    ...questionsOf(file),
    ...(file.base ? { base: file.base } : {}),
  }
}

/** A save target read for the check before writing over it: by ranges (the desktop app's), or as
 * the browser's File; undefined when it is not there. */
async function openTarget(
  handle: BrowserFileHandle,
  blobReader: (blob: Blob) => RangeReader,
  own: boolean,
): Promise<RangeReader | undefined> {
  // a platform that never reads a document back (Android's): the tab's own document, checked
  // when it was read or written, and one its picker made in this save have nothing to check;
  // any other is refused, unread (gladaudio.md, Versions)
  if (handle.writeOnly) {
    if (own || handle.created) return undefined
    throw new UnsupportedCapabilityError('Reading a saved document')
  }
  if (handle.ranges) return handle.ranges()
  try {
    return blobReader(await handle.getFile())
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === 'NotFoundError') return undefined
    throw error
  }
}

/** Whether `disk` holds what is `known` of it, a package folder whatever its own line ends. */
export async function sameFileContent(disk: OfficeFile, known: OfficeFile): Promise<boolean> {
  if (sameBytes(disk.bytes, known.bytes)) return true
  if (disk.form !== 'folder' || known.form !== 'folder') return false
  return (await import('./folder-changes')).sameFolder(disk.bytes, known.bytes)
}

/** Write permission on a file's or a folder's handle, asked for when not yet granted. */
async function ensureWritable(handle: BrowserFileHandle | DirectoryHandleLike): Promise<void> {
  if (
    !handle.queryPermission ||
    (await handle.queryPermission({ mode: 'readwrite' })) === 'granted'
  )
    return
  if ((await handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted')
    throw new PlatformError(
      'Write permission was denied. Your document remains open. Use Save As to choose another destination.',
      'permission-denied',
      'Save file',
    )
}

let dialogHost: Pick<PlatformOptions, 'confirm' | 'alert'> = {}

/**
 * The app's own dialogs behind `dialogs` where the options give none: the shell registers
 * its confirm dialog, an editor frame asks the shell (docs/spec/shell.md, no browser dialogs).
 */
export function setDialogHost(host: Pick<PlatformOptions, 'confirm' | 'alert'>): void {
  dialogHost = host
}

/** No database, permissions or network request is made until a capability is invoked. */
export function createPlatform(options: PlatformOptions = {}): Platform {
  const storage = options.storage ?? new IndexedDbStorage()
  const now = options.now ?? Date.now
  const createId = options.createId ?? browserId
  const pickers =
    options.pickers ??
    (() => (typeof window === 'undefined' ? {} : (window as unknown as BrowserPickers)))
  const handles = new Map<string, BrowserFileHandle | DirectoryHandleLike | null>()
  const imported = new WeakMap<File, string>()
  const saveResults = new Map<string, SaveResult>()
  /** the last save or rename of each file, which the next one waits for */
  const saves = new Map<string, Promise<unknown>>()
  function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
    const previous = saves.get(id)
    const pending = previous ? previous.then(run, run) : run()
    saves.set(id, pending)
    const cleanup = () => {
      if (saves.get(id) === pending) saves.delete(id)
    }
    void pending.then(cleanup, cleanup)
    return pending
  }
  /** the files opened in this session whose copy storage had no room for, and why */
  const unkept = new Map<string, PlatformError>()
  /** those of them whose handle it had no room for either: `handles` alone knows them */
  const unstoredHandles = new Set<string>()
  /**
   * The ids a Save As took to another file that storage has not recorded: what it holds under
   * them is the file before. An id is the file its tab has (docs/spec/shell.md, Saving).
   */
  const savedElsewhere = new Set<string>()
  /** the copies given for a file that could not be read (docs/spec/shell.md, Saving) */
  const unreadCopies = new WeakSet<OfficeFile>()
  const cutOffs = new WeakSet<OfficeFile>()
  /** a file just read, as the shell gets it; its stored copy never says it was cut off */
  const readFile = (file: OfficeFile & { cutOff?: boolean }): OfficeFile => {
    const given = officeFile(file)
    if (file.cutOff) cutOffs.add(given)
    return given
  }
  const recents = recentFiles(storage)

  async function visible<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (cause) {
      throw platformError(cause, operation)
    }
  }

  async function readInput(file: File, id = createId(), bytes?: Uint8Array): Promise<OfficeFile> {
    return {
      id,
      name: file.name,
      bytes: bytes ?? new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type || mimeTypeForName(file.name),
      lastModified: file.lastModified,
    }
  }

  /**
   * Store opened files' copies, all or none; when they do not all fit, each that does. A file
   * whose copy does not is open all the same (docs/spec/shell.md, Recent files, Storage full).
   */
  async function keepOpened(opened: { file: OfficeFile; handle?: StoredHandle }[]): Promise<void> {
    const mutations = opened.flatMap(({ file, handle }): StorageMutation[] => [
      ...keepMutations({ id: file.id, file, accessedAt: now() }),
      ...(handle ? [{ store: 'handles', key: handle.id, value: handle } as const] : []),
    ])
    try {
      await storage.write(mutations)
      for (const { file } of opened) kept(file.id)
    } catch (cause) {
      const reason = platformError(cause, 'Keep a copy')
      const reads = await storage.get('files', opened[0]!.file.id).then(
        () => true,
        () => false,
      )
      if (!reads) {
        for (const { file } of opened) {
          unkept.set(file.id, reason)
          unstoredHandles.add(file.id)
        }
        return
      }
      // storage that still reads may hold an older copy, which a restart would open as the file
      if (reason.code !== 'quota-exceeded') throw cause
      if (opened.length > 1) {
        for (const entry of opened) await keepOpened([entry])
        return
      }
      const { file } = opened[0]!
      const previous = await storage.get<StoredFile>('files', file.id)
      if (equalFileContent(previous?.file, file)) return
      await replaceCopy(file.id, mutations).catch((error: unknown) => {
        if (platformError(error, 'Keep a copy').code !== 'quota-exceeded') throw error
      })
    }
  }

  /**
   * Storage had no room for the new copy of a file that is on disk: drop the older one and try
   * once more. A restart would open the older copy as the file, and its Save write over the
   * newer one on disk; without it the new copy may fit. Fails when it still does not.
   */
  async function replaceCopy(id: string, mutations: StorageMutation[]): Promise<void> {
    await storage.write(forgetMutations(id))
    try {
      await storage.write(mutations)
      kept(id)
    } catch (cause) {
      const error = platformError(cause, 'Keep a copy')
      if (error.code !== 'quota-exceeded') throw error
      unkept.set(id, error)
      // the handle still leads to the file (`storedFile`) and the record lists it; both are
      // small enough to fit as a rule. Without the handle a later session's Save asks where
      await storage.write(awayMutations(mutations)).catch(() => unstoredHandles.add(id))
      throw error
    }
  }

  function kept(id: string): void {
    unkept.delete(id)
    unstoredHandles.delete(id)
  }

  async function importFile(file: File): Promise<OfficeFile> {
    const handle = options.handleOf?.(file)
    if (handle) return (await importHandles([handle]))[0]!
    const id = imported.get(file)
    if (id) {
      const previous = await storage.get<StoredFile>('files', id).catch(() => undefined)
      if (previous) return officeFile(previous.file)
    }
    const read = await readInput(file)
    await keepOpened([{ file: read }])
    imported.set(file, read.id)
    return officeFile(read)
  }

  async function openFiles(openOptions: OpenOptions = {}): Promise<OfficeFile[]> {
    const picker = pickers().showOpenFilePicker
    const record = openOptions.record ?? true
    if (!picker) {
      const files = await (options.inputFiles ?? inputFiles)(openOptions)
      if (!record) return Promise.all(files.map((source) => readInput(source)))
      // Persist the whole selection atomically; one unreadable file cannot partly replace recents.
      const imports = await Promise.all(
        files.map(async (source) => ({ source, file: await readInput(source) })),
      )
      const records = imports.map((entry) => entry.file)
      await keepOpened(records.map((file) => ({ file })))
      imports.forEach(({ source, file }) => imported.set(source, file.id))
      return records.map((file) => officeFile(file))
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
    if (!record)
      return Promise.all(selected.map(async (handle) => readInput(await handle.getFile())))
    return importHandles(selected)
  }

  /** A file's handle read as it is; a package folder's packed into its ZIP form. */
  async function readHandle(
    handle: BrowserFileHandle | DirectoryHandleLike,
    id: string,
    dir?: PackageDirectory,
  ): Promise<OfficeFile & { cutOff?: boolean }> {
    if (!isDirectoryHandle(handle)) return readInput(await handle.getFile(), id)
    // the folder code and its ZIP library load only for a folder
    const read = await (await import('./package-folder')).readFolderHandle(handle, dir)
    return { id, name: handle.name, ...read, lastModified: now(), form: 'folder' }
  }

  /** The same for one the user waits for, however long while its drive answers, else refused. */
  async function readAnswering(
    handle: BrowserFileHandle | DirectoryHandleLike,
    id: string,
    signal?: AbortSignal,
  ): ReturnType<typeof readHandle> {
    if (isDirectoryHandle(handle)) {
      const { answeringDirectory } = await import('./folder-changes')
      return readHandle(handle, id, answeringDirectory(handle, signal))
    }
    const read = await answeredBytes(handle, signal)
    const file = read.file ?? new File([], handle.name, { lastModified: now() })
    return readInput(file, id, read.bytes)
  }

  /** `id` alone has this file or folder now: every other id that had it asks where on its next save */
  async function takeEntry(
    handle: BrowserFileHandle | DirectoryHandleLike,
    id: string,
  ): Promise<StorageMutation[]> {
    const taken: StorageMutation[] = []
    if (!handle.isSameEntry) return taken
    for (const { id: other, handle: had } of await documentHandles(storage))
      if (other !== id && (await handle.isSameEntry(had).catch(() => false))) {
        handles.set(other, null)
        taken.push({ store: 'handles', key: other, delete: true })
      }
    return taken
  }

  async function importHandles(
    selected: (BrowserFileHandle | DirectoryHandleLike)[],
  ): Promise<OfficeFile[]> {
    if (!selected.length) return []
    const before = new Map(handles)
    const stored = await documentHandles(storage)
    const known = stored.filter(({ id }) => !savedElsewhere.has(id))
    // and the files open here whose handle storage does not have
    for (const id of new Set([...unstoredHandles, ...savedElsewhere])) {
      const handle = handles.get(id)
      if (handle) known.push({ id, handle })
    }
    const opened: { file: OfficeFile; handle: StoredHandle }[] = []
    for (const handle of selected) {
      let id: string | undefined
      if (handle.isSameEntry) {
        for (const entry of known) {
          // a browser's own handle refuses one that is not a browser's (a file in the cloud)
          if (await handle.isSameEntry(entry.handle).catch(() => false)) {
            id = entry.id
            break
          }
        }
      }
      id ??= createId()
      const file = await readHandle(handle, id)
      opened.push({ file, handle: { id, handle } })
      // Duplicate handles returned by a picker should still use the same browser-local ID.
      if (!known.some((entry) => entry.id === id)) known.push({ id, handle })
    }
    // a save took one of these ids to another file meanwhile: this one needs its own
    const moved = () => opened.some(({ file: { id } }) => handles.get(id) !== before.get(id))
    if (moved()) return importHandles(selected)
    await keepOpened(opened)
    if (moved()) return importHandles(selected)
    for (const { handle } of opened) handles.set(handle.id, handle.handle)
    return opened.map(({ file }) => readFile(file))
  }

  /**
   * The picked target, or `undefined` when the picker failed to open: Chrome on Linux with a
   * broken file-chooser portal rejects with a closed dialog's AbortError, none shown (shell.md,
   * Saving). The picker is asked synchronously, inside the caller's click, before any await.
   */
  async function chooseTarget(
    name: string,
    operation: string,
    extensions?: string[],
    /** the file a Save As started from: the desktop dialog starts in its folder */
    currentPath?: string,
  ): Promise<BrowserFileHandle | undefined> {
    const types = pickerTypes(extensions?.map((extension) => `.${extension}`))
    const opened = now()
    try {
      return await pickers().showSaveFilePicker!.call(pickers(), {
        suggestedName: name,
        ...(types ? { types } : {}),
        ...(currentPath ? { currentPath } : {}),
      })
    } catch (error) {
      if (!isPlatformCancellation(error)) throw error
      if (!options.abortIsClose && now() - opened < PICKER_FAILED_MS) {
        console.warn('GladOffice: the save picker did not open; downloading instead', error)
        return undefined
      }
      throw new PlatformCancelledError(operation, error)
    }
  }

  async function writeTarget(
    handle: BrowserFileHandle | DirectoryHandleLike,
    bytes: Uint8Array,
    /** a plain Save to the tab's own document */
    own = false,
    /** the only contents such a Save may replace */
    expected?: readonly Uint8Array[],
  ): Promise<Map<string, Uint8Array> | undefined> {
    await ensureWritable(handle)
    const guard = await import('./write-guard')
    const fault = (error: unknown) => {
      throw guard.diskFault(handle.name, error)
    }
    // a package folder: only the entries that changed are written; its entries as it holds
    // them now come back
    if (isDirectoryHandle(handle)) {
      const { writeFolderHandle } = await import('./package-folder')
      const check =
        expected &&
        (async () => (await import('./folder-changes')).assertFolderUnchanged(handle, expected))
      return writeFolderHandle(handle, bytes, check).catch(fault)
    }
    // no file is written over an audio project of a newer version, in any format
    // (gladaudio.md, Versions): only its project.json is read, by ranges
    await guard.assertWritableTarget({
      kind: 'file',
      name: handle.name,
      open: () => openTarget(handle, guard.blobReader, own),
      expected,
    })
    const writer = await handle.createWritable(expected && { expected }).catch(fault)
    try {
      await writer.write(bytes as Uint8Array<ArrayBuffer>)
      await writer.close()
    } catch (error) {
      // Aborting keeps the previous on-disk file intact when the browser supports it.
      try {
        await writer.abort?.(error)
      } catch (abortError) {
        console.error('GladOffice could not abort an incomplete save', abortError)
      }
      fault(error)
    }
  }

  /** An export (a PNG, a zip…): written where the user picks, or downloaded; never a recent file. */
  async function exportFile(file: OfficeFile): Promise<ExportMethod> {
    let pickerFailed = false
    if (pickers().showSaveFilePicker) {
      // an export is a format the user chose, plain text too: its name keeps the extension
      const required = ownExtensions(file.name)
      const handle = await chooseTarget(file.name, 'Export file', required)
      if (handle) {
        await checkExtension(handle, required, 'Export file', true)
        await writeTarget(handle, file.bytes)
        return 'file-system'
      }
      pickerFailed = true
    }
    await (options.download ?? downloadFile)(file)
    return pickerFailed ? 'picker-failed' : 'download'
  }

  /** Save As to a folder: the package goes in the picked folder or a folder of its own. */
  async function chooseFolder(
    input: OfficeFile,
    replace: SaveOptions['replaceFolder'],
  ): Promise<DirectoryHandleLike> {
    let picked: DirectoryHandleLike
    try {
      picked = await pickers().showDirectoryPicker!.call(pickers(), { mode: 'readwrite' })
    } catch (error) {
      if (isPlatformCancellation(error)) throw new PlatformCancelledError('Save file', error)
      throw error
    }
    await ensureWritable(picked)
    const { saveFolderHandle } = await import('./package-folder')
    return saveFolderHandle(picked, input.name, input.bytes, replace)
  }

  async function saveFile(input: OfficeFile, saveOptions: SaveOptions): Promise<OfficeFile> {
    let handle: BrowserFileHandle | DirectoryHandleLike | undefined
    let own = false
    const picker = pickers().showSaveFilePicker
    const selectTarget = () => {
      saveOptions.onPick?.()
      return chooseTarget(
        input.name,
        'Save file',
        saveOptions.extensions,
        pathOf(saveOptions.startFrom ?? input.id),
      )
    }
    let pickerFailed = false
    // the user chose where this save goes (Save As, or a Save with no file to write yet)
    let picked = false
    const pick = async () => {
      const target = saveOptions.target ?? (await selectTarget())
      pickerFailed = !target
      picked = !!target
      return target
    }
    // A new file or Save As must open the picker before any asynchronous storage access.
    if (saveOptions.saveAs && saveOptions.folder) {
      saveOptions.onPick?.()
      handle = await chooseFolder(input, saveOptions.replaceFolder)
      picked = true
    } else if (saveOptions.saveAs && (picker || saveOptions.target)) {
      handle = await pick()
    } else if (!saveOptions.saveAs) {
      const stored = await storage.get<StoredHandle>('handles', input.id).then(
        (entry) => entry?.handle ?? null,
        () => undefined,
      )
      handle = handles.get(input.id) ?? undefined
      if (!handles.has(input.id)) handle = stored ?? undefined
      // another window's Save As took this file over and removed its handle here
      // (docs/spec/shell.md, Saving); unreadable storage leaves this window's own
      else if (stored === null && !unstoredHandles.has(input.id)) handle = undefined
      // a plain Save to the document the tab opened or last saved: its version was checked
      // when it was read or written
      own = !!handle
      if (!handle && picker) handle = await pick()
    }
    if (saveOptions.agent && handle && ('newer' in handle || 'site' in handle))
      throw new PlatformError(
        'Saving sends this file to the user’s cloud storage or a website: ask the user to save it.',
        'permission-denied',
        'Save file',
        { params: { cloud: 'agent' } },
      )
    // the target carries the format's extension (a folder is named by the user or its file)
    if (handle && !isDirectoryHandle(handle)) {
      const required = requiredExtensions(input, saveOptions.extensions)
      await checkExtension(handle, required, 'Save file', picked)
    }
    // a file written into a folder is marked so; a file written as a file is not
    const { form: _form, ...plain } = input
    const file: OfficeFile = {
      ...plain,
      name: handle?.name ?? input.name,
      lastModified: now(),
      ...(handle && isDirectoryHandle(handle) ? { form: 'folder' as const } : {}),
    }
    let method: SaveResult['method']
    saveOptions.onWrite?.(own)
    if (handle) {
      let expected: Uint8Array[] | undefined
      if (own && !saveOptions.replace) {
        const base =
          saveOptions.base === undefined
            ? (await storage.get<StoredFile>('files', input.id).catch(() => undefined))?.file.bytes
            : saveOptions.base
        // the bytes to write count too: a save written though it was reported as failed
        expected = [...(base ? [base] : []), file.bytes]
      } else if (saveOptions.target && !saveOptions.replace) expected = [] // a new file: nothing yet
      const entries = await writeTarget(handle, file.bytes, own, expected)
      if (entries) saveOptions.onEntries?.(entries)
      handles.set(file.id, handle)
      if (picked) savedElsewhere.add(file.id)
      method = 'file-system'
    } else {
      await (options.download ?? downloadFile)(file)
      method = 'download'
      // Save As without a native target must never silently reuse the previous disk file.
      if (saveOptions.saveAs) {
        handles.set(file.id, null)
        savedElsewhere.add(file.id)
      }
    }
    const result: SaveResult = {
      file,
      method,
      persistedLocally: false,
      ...(pickerFailed ? { pickerFailed: true as const } : {}),
      ...(picked && handle ? { picked: true as const } : {}),
    }
    saveResults.set(file.id, result)
    const mutations: StorageMutation[] = [
      ...keepMutations({ id: file.id, file, accessedAt: now() }),
      ...[input, ...(saveOptions.obsolete ?? [])].map((copy): StorageMutation => ({
        store: 'autosaves',
        key: copy.id,
        delete: true,
        ifFileEquals: copy,
      })),
    ]
    if (handle) {
      mutations.push({
        store: 'handles',
        key: file.id,
        value: { id: file.id, handle } satisfies StoredHandle,
      })
      // a picked file may be open in another tab: one file has one live id (shell.md, Saving)
      if (picked) mutations.push(...(await takeEntry(handle, file.id)))
    } else if (saveOptions.saveAs) mutations.push({ store: 'handles', key: file.id, delete: true })
    try {
      await storage.write(mutations).catch(async (error: unknown) => {
        // after a download the older copy may be all there is
        if (!handle || platformError(error, 'Save file').code !== 'quota-exceeded') throw error
        await replaceCopy(file.id, mutations)
      })
      savedElsewhere.delete(file.id)
      result.persistedLocally = true
      kept(file.id)
    } catch (error) {
      throw new SavePersistenceError(result, error)
    }
    // the save's own snapshot, which nothing here keeps: no further copy of the bytes
    return file
  }

  /** The file on disk where another program changed it since its copy was stored, and it may be
   * read without asking: the copy follows it. `unread`: reading was allowed, but failed. */
  async function changedFile(
    id: string,
    copy: OfficeFile,
    { quick, ask, agent, signal }: NonNullable<Parameters<Platform['files']['get']>[1]>,
  ): Promise<OfficeFile | 'unread' | undefined> {
    const live = handles.get(id)
    const stored = savedElsewhere.has(id)
      ? live && { id, handle: live }
      : await storage.get<StoredHandle>('handles', id)
    if (!stored?.handle) return undefined // or a cloud file's record, in a build without the cloud
    const plain = isDirectoryHandle(stored.handle) ? undefined : stored.handle
    const cloud = ask && !agent && plain?.newer
    if (plain?.writeOnly && !cloud) return undefined
    const leave = (await stored.handle.queryPermission?.({ mode: 'read' })) ?? 'granted'
    if (leave !== 'granted' && !cloud) return undefined
    // moved, deleted or emptied since (a save picker empties its file): the copy is all there is
    const read: ReturnType<typeof readHandle> = cloud
      ? cloud(copy.bytes, signal).then((file) => (file ? readInput(file, id) : copy))
      : ask
        ? readAnswering(stored.handle, id, signal)
        : readHandle(stored.handle, id)
    const file = await (quick && !ask ? answered(read) : read).catch(() => undefined)
    if (!file) return 'unread'
    if (!file.bytes.length && !cloud) return undefined // in the cloud no picker empties a file
    if (!file.cutOff && (await sameFileContent(file, copy))) return undefined
    if (signal?.aborted || handles.get(id) !== live) return undefined
    await keepOpened([{ file, handle: stored }])
    handles.set(id, stored.handle)
    return readFile(file)
  }

  /**
   * A file's stored copy, or the file itself where storage had no room for one and its handle
   * may be read without asking. When the user opens it (`ask`), or with `disk`, the file on
   * disk comes first; where a Save As took the id elsewhere, the file before opens apart.
   */
  async function storedFile(
    id: string,
    options: Parameters<Platform['files']['get']>[1] = {},
  ): Promise<OfficeFile | undefined> {
    const { ask = false, disk = ask, quick = ask, agent, signal } = options
    const live = handles.get(id)
    const entry = await storage.get<StoredFile>('files', id)
    if (ask && savedElsewhere.has(id)) {
      const handle = (await storage.get<StoredHandle>('handles', id))?.handle
      const away = handle && !(agent && 'newer' in handle)
      if (away) return openAway({ id: createId(), handle }, signal)
      return entry && officeFile({ ...entry.file, id: createId() })
    }
    if (entry) {
      const changed = disk
        ? await changedFile(id, entry.file, { quick, ask, agent, signal })
        : undefined
      if (changed && changed !== 'unread') return changed
      if (signal?.aborted) return undefined
      // another opening or a save has set the file's handle meanwhile: `entry` may be out of date
      if (disk && handles.get(id) !== live) return storedFile(id, options)
      const own = ask && ((await storage.get<StoredHandle>('handles', id))?.handle ?? null)
      if (own !== false && handles.get(id) === live) handles.set(id, own)
      await recents.correct(entry)
      if (ask && !signal?.aborted) await recents.opened(id, now())
      const copy = officeFile(entry.file)
      if (changed) unreadCopies.add(copy)
      return copy
    }
    const handle = (await storage.get<StoredHandle>('handles', id))?.handle
    if (!handle) return undefined
    if (ask && !(agent && 'newer' in handle)) return openAway({ id, handle }, signal)
    const leave = (await handle.queryPermission?.({ mode: 'read' })) ?? 'granted'
    if (leave !== 'granted') return undefined
    const read = readHandle(handle, id)
    // moved or deleted since, or on a platform that never reads a document back
    return (quick ? answered(read) : read).then(readFile).catch(() => undefined)
  }

  /** The user opens a file kept on disk only: its copy is stored again. */
  async function openAway(stored: StoredHandle, signal?: AbortSignal): Promise<OfficeFile> {
    const { id, handle } = stored
    const mode = { mode: 'read' } as const
    if (
      handle.queryPermission &&
      (await handle.queryPermission(mode)) !== 'granted' &&
      (await handle.requestPermission?.(mode)) !== 'granted'
    )
      throw new PlatformError('Reading the file was not allowed.', 'read-denied', 'Read file')
    const file = await readHandle(handle, id)
    if (signal?.aborted) return file
    await keepOpened([{ file, handle: stored }])
    handles.set(id, handle)
    return readFile(file)
  }

  /**
   * Whether a file is on disk as its copy was stored, seen through its handle without asking
   * for permission. A folder has neither the copy's packed size nor one date.
   */
  async function onDisk({ id, size, storedAt = 0 }: RecentFile): Promise<boolean> {
    const handle = (await storage.get<StoredHandle>('handles', id))?.handle
    if (!handle || (!isDirectoryHandle(handle) && handle.writeOnly)) return false
    const leave = (await handle.queryPermission?.({ mode: 'read' })) ?? 'granted'
    if (leave !== 'granted') return false
    try {
      if (isDirectoryHandle(handle)) return !!(await handle.getFileHandle('mimetype'))
      // the desktop app's `getFile` reads the whole file and dates it now; `ranges` only looks
      if (handle.ranges) return (await handle.ranges())?.size === size
      const file = await handle.getFile()
      return file.size === size && file.lastModified <= storedAt
    } catch {
      return false
    }
  }

  /** Desktop handles hold the path their native picker or launch file gave. */
  function pathOf(id: string): string | undefined {
    const path = (handles.get(id) as { path?: unknown } | null | undefined)?.path
    return typeof path === 'string' ? path : undefined
  }

  /**
   * The file's stored copy takes the new name (docs/spec/shell.md, Tabs › Names), and in the
   * desktop app the file on disk. A browser does not rename that: `FileSystemFileHandle.move()`
   * may replace a file that has the name, and a handle cannot tell whether there is one.
   */
  async function renameFile(id: string, name: string): Promise<RenameOutcome> {
    const handle = handles.has(id)
      ? handles.get(id)
      : (await storage.get<StoredHandle>('handles', id))?.handle
    const stored = await storage.get<StoredFile>('files', id)
    const mutations: StorageMutation[] = []
    if (stored) mutations.push(...keepMutations({ ...stored, file: { ...stored.file, name } }))
    const moved =
      handle && !isDirectoryHandle(handle)
        ? await handle.renamed?.(name).catch(() => undefined)
        : undefined
    if (moved) {
      try {
        if (!stored) mutations.push(...(await renameAway(storage, id, name)))
        mutations.push({ store: 'handles', key: id, value: { id, handle: moved } })
        // a tab may still name this path, though its file had gone
        mutations.push(...(await takeEntry(moved, id)))
        await storage.write(mutations)
        handles.set(id, moved)
        return 'renamed'
      } catch (error) {
        // after a restart only storage knows the path: the file goes back to the one it has
        const back = await moved.renamed?.(handle!.name).catch(() => undefined)
        handles.set(id, back ?? moved)
        if (!back) savedElsewhere.add(id)
        throw error
      }
    }
    // The handle still names the old file: a tab reopened from Recent has no Save As
    // promise, so without the handle its next Save asks where instead of overwriting.
    // A file with no stored copy keeps it: only the handle leads to it, under its old name.
    if (stored && handle) mutations.push({ store: 'handles', key: id, delete: true })
    if (mutations.length) await storage.write(mutations)
    if (!handle) return 'none'
    handles.set(id, null)
    return 'save-as'
  }

  return {
    files: {
      rename: (id, name) => inTurn(id, () => visible('Rename file', () => renameFile(id, name))),
      open: (openOptions) => visible('Open files', () => openFiles(openOptions)),
      fromFile: (file) => visible('Import file', () => importFile(file)),
      openHandles: (selected) => visible('Open files', () => importHandles(selected)),
      canSaveFolders: () => !!pickers().showDirectoryPicker,
      ...projectFolder({ storage, visible, pickers, ensureWritable, handles, inTurn }),
      openFolder: () =>
        visible('Open files', async () => {
          let picked: DirectoryHandleLike
          try {
            picked = await pickers().showDirectoryPicker!.call(pickers(), { mode: 'readwrite' })
          } catch (error) {
            if (isPlatformCancellation(error)) return []
            throw error
          }
          return importHandles([picked])
        }),
      async recall(id) {
        // a tab restored from the last session: its file's handle, so `path` knows it again
        if (!handles.has(id)) {
          const stored = await storage.get<StoredHandle>('handles', id)
          if (stored) handles.set(id, stored.handle)
        }
        return !!handles.get(id)
      },
      path: pathOf,
      diskReader(id) {
        const handle = handles.get(id)
        if (!handle || isDirectoryHandle(handle) || handle.writeOnly) return undefined
        return () =>
          visible('Read file', async () => {
            // a handle restored from the last session asks again before it reads
            if (
              handle.queryPermission &&
              (await handle.queryPermission({ mode: 'read' })) !== 'granted'
            )
              await handle.requestPermission?.({ mode: 'read' })
            return new Uint8Array(await (await handle.getFile()).arrayBuffer())
          })
      },
      save(file, saveOptions = {}) {
        // Snapshot immediately, before the caller can mutate a view into engine-owned memory.
        const snapshot = heldFile(file)
        return inTurn(file.id, () => visible('Save file', () => saveFile(snapshot, saveOptions)))
      },
      export: (file) => visible('Export file', () => exportFile(copyOfficeFile(file))),
      get: (id, getOptions) => visible('Read file', () => storedFile(id, getOptions)),
      recent: (soFar) => visible('Read recent files', () => recents.list(soFar)),
      notKept: (id) => unkept.get(id),
      isUnreadCopy: (file) => unreadCopies.has(file),
      isCutOff: (file) => cutOffs.has(file),
      limitCopies: (bytes, inUse) =>
        visible('Keep a copy', () => recents.limit(bytes, inUse, onDisk)),
      sweep: async () => storage.sweep?.(),
      forget: (ids) =>
        visible('Clear recent files', () =>
          storage.write(
            ids.flatMap((id) => [
              ...forgetMutations(id),
              { store: 'handles', key: id, delete: true } as const,
            ]),
          ),
        ),
      lastSaveResult(id) {
        const result = saveResults.get(id)
        saveResults.delete(id)
        return result
      },
    },
    settings: {
      get: <T>(key: string, fallback: T) =>
        visible('Read setting', async () => {
          const entry = await storage.get<{ value: T }>('settings', key)
          return entry ? entry.value : fallback
        }),
      set: <T>(key: string, value: T) =>
        visible('Save setting', () =>
          storage.write([{ store: 'settings', key, value: { value } }]),
        ),
    },
    autosave: {
      put(file) {
        const snapshot = heldFile(file)
        return visible('Autosave document', () =>
          storage.write([{ store: 'autosaves', key: snapshot.id, value: snapshot }]),
        )
      },
      get: (id) =>
        visible('Read recovery copy', async () => {
          const file = await storage.get<OfficeFile>('autosaves', id)
          return file && officeFile(file)
        }),
      list: (unreadable) =>
        visible('Read recovery copies', async () => {
          const files: OfficeFile[] = []
          if (!unreadable)
            files.push(
              ...(await storage.all<OfficeFile>('autosaves')).map((file) => officeFile(file)),
            )
          // a transaction each: one read that fails ends its transaction
          else
            for (const id of await storage.keys('autosaves'))
              try {
                const file = await storage.get<OfficeFile>('autosaves', id)
                if (file) files.push(officeFile(file))
              } catch (error) {
                unreadable(id, error)
              }
          return files.sort((a, b) => b.lastModified - a.lastModified)
        }),
      remove: (id, ifFileEquals) =>
        visible('Remove recovery copy', () =>
          storage.write([
            {
              store: 'autosaves',
              key: id,
              delete: true,
              ...(ifFileEquals ? { ifFileEquals } : {}),
            },
          ]),
        ),
    },
    dialogs: {
      confirm: (message, labels) =>
        visible('Confirm', async () => {
          const confirm = options.confirm ?? dialogHost.confirm
          if (!confirm) throw new UnsupportedCapabilityError('Confirmation dialog')
          return labels ? confirm(message, labels) : confirm(message)
        }),
      alert: (message, title) =>
        visible('Show alert', async () => {
          const show = options.alert ?? dialogHost.alert
          if (!show) throw new UnsupportedCapabilityError('Alert dialog')
          await show(message, title)
        }),
    },
    ...(options.keychain ? { keychain: options.keychain } : {}),
    ...(options.fetch ? { network: { fetch: options.fetch } } : {}),
    ...(options.app ? { app: options.app } : {}),
    ...(options.gitFolder ? { gitFolder: options.gitFolder } : {}),
  }
}
