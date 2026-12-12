// SPDX-License-Identifier: Apache-2.0
// The system dialogs run in the main process, so the addon records what the user picked
// (docs/spec/desktop-file-access.md) and chooses where they start (docs/spec/desktop.md,
// Dialog start folder).
import { realpathSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron'
import type { Addon, Confirmation } from './addon'

type Filter = { name: string; extensions: string[] }
type Dialogs = Pick<Dialog, 'showOpenDialog' | 'showSaveDialog' | 'showMessageBox'>
type Picks = Pick<
  Addon,
  'dialogStart' | 'plainName' | 'folderDialogStart' | 'filesPicked' | 'folderPicked'
>

export function dialogCommands(
  dialog: Dialogs,
  addon: Picks,
  window: () => BrowserWindow,
  folders: { home: string | null; refusal: string },
) {
  return {
    async pick_open_files(multiple: boolean | null, filters: Filter[]): Promise<string[]> {
      const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
        defaultPath: addon.dialogStart(null, null) ?? undefined,
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters,
      })
      if (canceled || !filePaths.length) return []
      addon.filesPicked(filePaths)
      return filePaths
    },

    // the file a Save As started from says only where the dialog starts, never a grant
    async pick_save_file(
      suggestedName: string | null,
      currentPath: string | null,
      filters: Filter[],
    ): Promise<string | null> {
      const start = addon.dialogStart(currentPath, suggestedName)
      const name = suggestedName === null ? null : addon.plainName(suggestedName)
      const defaultPath = start && name ? join(start, name) : (name ?? start ?? undefined)
      const { canceled, filePath } = await dialog.showSaveDialog(window(), {
        defaultPath,
        filters,
        properties: ['showOverwriteConfirmation', 'createDirectory'],
      })
      if (canceled || !filePath) return null
      addon.filesPicked([filePath])
      return filePath
    },

    // without a document the start stays the system's, as for a document folder's Save As
    async pick_folder(currentPath: string | null): Promise<string | null> {
      const start = currentPath === null ? null : addon.folderDialogStart(currentPath)
      const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
        defaultPath: start ?? undefined,
        properties: ['openDirectory', 'createDirectory'],
      })
      const picked = canceled ? undefined : filePaths[0]
      if (!picked) return null
      // granted as checked: a link pointed at home later must not move the grant
      const folder = real(picked)
      if (refusedFolder(folder, folders.home && real(folders.home))) {
        await dialog.showMessageBox(window(), {
          type: 'warning',
          message: folders.refusal,
          noLink: true,
        })
        return null
      }
      addon.folderPicked(folder)
      return folder
    },
  }
}

const real = (path: string) => {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

/**
 * A folder grant takes everything below it and is kept (desktop-file-access.md, Granted
 * paths): never the root, home or above it, or a hidden folder.
 */
function refusedFolder(folder: string, home: string | null): boolean {
  const fold = (path: string) => {
    const bare = path.length > 1 ? path.replace(/[\\/]+$/, '') : path
    return process.platform === 'linux' ? bare : bare.toLowerCase()
  }
  const at = fold(folder)
  if (dirname(at) === at || at.split(/[\\/]/).some((name) => name.startsWith('.'))) return true
  if (!home) return false
  const within = (parent: string) => at === parent || at.startsWith(parent + sep)
  const own = fold(home)
  return (
    at === own ||
    own.startsWith(at + sep) ||
    [fold(join(home, 'AppData')), fold(join(home, 'Library'))].some(within)
  )
}

/** A question in the app's own dialog; Escape picks `cancelId`, which is also the default. */
export interface Choice {
  title: string
  message: string
  buttons: string[]
  cancelId: number
}

/**
 * Asked by the main process, never by the page (docs/spec/ai-acp.md): the local agents'
 * confirmation and each permission an agent asks for. Answers the index of the button.
 */
export async function choose(
  dialog: Pick<Dialog, 'showMessageBox'>,
  window: BrowserWindow | null,
  text: Choice,
): Promise<number> {
  const options: MessageBoxOptions = {
    type: 'question',
    title: text.title,
    message: text.message,
    buttons: text.buttons,
    defaultId: text.cancelId,
    cancelId: text.cancelId,
    noLink: true,
  }
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  return response
}

/**
 * The local agents' confirmation before a wider setting is saved (docs/spec/ai-acp.md), its
 * words chosen by the addon in the page's language: only Allow says yes; Escape is Cancel.
 */
export async function confirmAgents(
  dialog: Pick<Dialog, 'showMessageBox'>,
  window: BrowserWindow | null,
  { title, message, allow, cancel }: Confirmation,
): Promise<boolean> {
  return (
    (await choose(dialog, window, { title, message, buttons: [allow, cancel], cancelId: 1 })) === 0
  )
}
