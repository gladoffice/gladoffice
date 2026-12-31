// SPDX-License-Identifier: Apache-2.0
// Folders in the handles store: Code & Text's project folder (docs/spec/editors/code.md), and a
// document that becomes one (docs/spec/git-folder.md).
import { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'
import { isPlatformCancellation } from './errors'
import type {
  BrowserFileHandle,
  BrowserPickers,
  Platform,
  PlatformStorage,
  StoredHandle,
} from './types'

/** Code & Text's project folder in the handles store; no file id has this form. */
const PROJECT_FOLDER_KEY = 'code-project-folder'
/** The documents' handles: the project folder is none, even when the same folder is opened as one. */
export const documentHandles = async (storage: PlatformStorage): Promise<StoredHandle[]> => {
  const all = await storage.all<StoredHandle>('handles').catch((): StoredHandle[] => [])
  return all.filter((entry) => entry.id !== PROJECT_FOLDER_KEY)
}

interface Host {
  storage: PlatformStorage
  visible<T>(operation: string, fn: () => Promise<T>): Promise<T>
  pickers(): BrowserPickers
  ensureWritable(handle: DirectoryHandleLike): Promise<void>
  handles: Map<string, BrowserFileHandle | DirectoryHandleLike | null>
  inTurn<T>(id: string, run: () => Promise<T>): Promise<T>
}

export const projectFolder = ({
  storage,
  visible,
  pickers,
  ensureWritable,
  handles,
  inTurn,
}: Host) =>
  ({
    toFolder: (id, path, files) =>
      inTurn(id, async () =>
        (await import('./desktop-git')).fileToFolder({ storage, handles }, id, path, files),
      ),
    rememberProjectFolder: (handle) =>
      visible('Open files', () =>
        storage.write([
          handle
            ? {
                store: 'handles',
                key: PROJECT_FOLDER_KEY,
                value: { id: PROJECT_FOLDER_KEY, handle } satisfies StoredHandle,
              }
            : { store: 'handles', key: PROJECT_FOLDER_KEY, delete: true },
        ]),
      ),
    recallProjectFolder: async () => {
      let handle: StoredHandle['handle'] | undefined
      try {
        handle = (await storage.get<StoredHandle>('handles', PROJECT_FOLDER_KEY))?.handle
      } catch {
        // a desktop folder that is gone, or storage that cannot be read: nothing to reopen
        return null
      }
      if (!isDirectoryHandle(handle)) return null
      const state = await handle.queryPermission?.({ mode: 'readwrite' })
      return { handle, granted: state === undefined || state === 'granted' }
    },
    pickProjectFolder: () =>
      visible('Open files', async () => {
        try {
          const picked = await pickers().showDirectoryPicker!.call(pickers(), {
            mode: 'readwrite',
          })
          await ensureWritable(picked)
          return picked
        } catch (error) {
          if (isPlatformCancellation(error)) return null
          throw error
        }
      }),
  }) satisfies Partial<Platform['files']>
